// Real-time admin notifications (Socket.IO) and customer push notifications (Expo Push API).
const config = require('../config');
const { q } = require('../db');

let io = null;

function setIO(instance) {
  io = instance;
}

const isExpoToken = (t) => typeof t === 'string' && /^Expo(nent)?PushToken\[/.test(t);

/** Send one push message to many Expo push tokens (100 per request, Expo's limit). Never throws. */
async function sendPush(tokens, title, body, data = {}, channelId = 'orders') {
  const to = [...new Set(tokens.filter(isExpoToken))];
  for (let i = 0; i < to.length; i += 100) await sendBatch(to.slice(i, i + 100), title, body, data, channelId);
}

async function sendBatch(to, title, body, data, channelId) {
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (config.expoAccessToken) headers.Authorization = `Bearer ${config.expoAccessToken}`;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(to.map((t) => ({ to: t, title, body, data, sound: 'default', channelId, priority: 'high' }))),
    });
    if (!res.ok) return console.warn('Expo push failed', res.status, await res.text());
    const { data: tickets = [] } = await res.json();
    const errors = new Set();
    tickets.forEach((t, i) => {
      if (t.status !== 'error') return;
      // The app was removed from this phone: stop sending to it.
      if (t.details?.error === 'DeviceNotRegistered') {
        q.run('UPDATE users SET push_token = NULL WHERE push_token = ?', to[i]);
        q.run('UPDATE admins SET push_token = NULL WHERE push_token = ?', to[i]);
      } else errors.add(t.message);
    });
    errors.forEach((m) => console.warn('Expo push rejected:', m));
  } catch (err) {
    console.warn('Expo push error', err.message);
  }
}

/** Persist an admin notification, broadcast it to open dashboards and push it to admins' phones. */
// Socket rooms: every Super Admin joins 'admins:all'; a branch manager joins 'branch:<id>'.
const adminRooms = (branchId) => ['admins:all', ...[branchId].flat().filter(Boolean).map((id) => `branch:${id}`)];

/**
 * Persist an admin notification, broadcast it to open dashboards and push it to phones:
 * Super Admins get every alert; branch managers get the alerts of their branch.
 */
function notifyAdmins({ type, title, body, orderId = null, productId = null, branchId = null, payload = {} }) {
  const info = q.run(
    'INSERT INTO admin_notifications (type, title, body, order_id, product_id, branch_id) VALUES (?, ?, ?, ?, ?, ?)',
    type, title, body, orderId, productId, branchId
  );
  const notification = q.get('SELECT * FROM admin_notifications WHERE id = ?', info.lastInsertRowid);
  if (io) io.to(adminRooms(branchId)).emit('notification', { ...notification, payload });
  const tokens = q.all(
    `SELECT push_token FROM admins WHERE push_token IS NOT NULL
        AND (role = 'SUPER_ADMIN' OR (role = 'BRANCH_MANAGER' AND ? IS NOT NULL AND branch_id = ?))`,
    branchId, branchId
  ).map((r) => r.push_token);
  sendPush(tokens, title, body, { admin: true, type, orderId, productId, branchId });
  return notification;
}

/** Broadcast a non-persisted event (e.g. order list refresh) to Super Admins and the managers of a branch (or several). */
function emitAdmins(event, data, branchId = null) {
  if (io) io.to(adminRooms(branchId)).emit(event, data);
}

// ---------- Live stock for customers ----------
// A version per branch that changes whenever its products or stock change. Open apps hear about it at once over
// the socket, and compare versions after being offline or in the background. A restart changes every version,
// which only makes each app load its products once more.
const started = Date.now();
let changes = 0;
const versions = new Map();
const stockVersion = (branchId) => versions.get(Number(branchId)) || `${started}`;

/** Tell customers' open apps to reload products and stock: at these branches, or everywhere when none are given. */
function stockChanged(branchIds) {
  const ids = branchIds ? [branchIds].flat().map(Number) : require('./branches').allBranches().map((b) => b.id);
  changes++;
  for (const id of ids) versions.set(id, `${started}-${changes}`);
  if (io) io.to('customers').emit('stock:changed', { versions: Object.fromEntries(ids.map((id) => [id, stockVersion(id)])) });
}

/** Emit to a specific customer's socket room (used when the app is open). */
function emitUser(userId, event, data) {
  if (io) io.to(`user:${userId}`).emit(event, data);
}

/** Emit to one staff member's open app (delivery partners). */
function emitStaff(adminId, event, data) {
  if (io) io.to(`staff:${adminId}`).emit(event, data);
}

/** Close a staff member's live connections: their login was deleted or changed, so they join again with the new rights. */
function dropStaff(adminId) {
  if (io) io.in(`staff:${adminId}`).disconnectSockets(true);
}

/** Send a push notification to a staff member's phone. Never throws. */
async function pushToStaff(adminId, title, body, data = {}) {
  const a = q.get('SELECT push_token FROM admins WHERE id = ?', adminId);
  if (a) await sendPush([a.push_token], title, body, { admin: true, ...data });
}

/** Send a push notification to a customer's device via Expo. Never throws. */
async function pushToUser(userId, title, body, data = {}) {
  const user = q.get('SELECT push_token FROM users WHERE id = ?', userId);
  if (user) await sendPush([user.push_token], title, body, data);
}

/**
 * Tell customers about an offer: a phone notification to everyone who can use it (all customers, or one
 * branch's customers), plus the pop-up the app shows from GET /offers/announcement.
 * Customers who switched offer alerts off are left out. Returns how many people it is for.
 */
function announceOffer(offer) {
  const at = new Date().toISOString();
  q.run('UPDATE offers SET notified_at = ? WHERE id = ?', at, offer.id);
  const people = q.all(
    'SELECT push_token FROM users WHERE is_active = 1 AND offer_alerts = 1 AND (? IS NULL OR branch_id = ?)',
    offer.branch_id, offer.branch_id
  );
  const tokens = people.map((r) => r.push_token).filter(isExpoToken);
  const title = [offer.emoji, offer.title].filter(Boolean).join(' ');
  const body = [offer.badge, offer.subtitle].filter(Boolean).join(' · ') || 'Tap to see the products on offer';
  sendPush(tokens, title, body, {
    type: 'OFFER', offerId: offer.id, title: offer.title, categoryId: offer.category_id, notifiedAt: at,
  }, 'offers');
  return { customers: people.length, phones: new Set(tokens).size };
}

module.exports = { stockVersion, stockChanged, announceOffer, setIO, notifyAdmins, emitAdmins, emitUser, emitStaff, dropStaff, pushToUser, pushToStaff };
