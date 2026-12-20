// Real-time admin notifications (Socket.IO) and customer push notifications (Expo Push API).
const config = require('../config');
const { q } = require('../db');

let io = null;

function setIO(instance) {
  io = instance;
}

const isExpoToken = (t) => typeof t === 'string' && /^Expo(nent)?PushToken\[/.test(t);

/** Send one push message to several Expo push tokens. Never throws. */
async function sendPush(tokens, title, body, data = {}) {
  const to = [...new Set(tokens.filter(isExpoToken))];
  if (!to.length) return;
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (config.expoAccessToken) headers.Authorization = `Bearer ${config.expoAccessToken}`;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(to.map((t) => ({ to: t, title, body, data, sound: 'default', channelId: 'orders', priority: 'high' }))),
    });
    if (!res.ok) console.warn('Expo push failed', res.status, await res.text());
  } catch (err) {
    console.warn('Expo push error', err.message);
  }
}

/** Persist an admin notification, broadcast it to open dashboards and push it to admins' phones. */
// Socket rooms: every Super Admin joins 'admins:all'; a branch manager joins 'branch:<id>'.
const adminRooms = (branchId) => (branchId ? ['admins:all', `branch:${branchId}`] : ['admins:all']);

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
        AND (role != 'BRANCH_MANAGER' OR (? IS NOT NULL AND branch_id = ?))`,
    branchId, branchId
  ).map((r) => r.push_token);
  sendPush(tokens, title, body, { admin: true, type, orderId, productId, branchId });
  return notification;
}

/** Broadcast a non-persisted event (e.g. order list refresh) to Super Admins and the branch's managers. */
function emitAdmins(event, data, branchId = null) {
  if (io) io.to(adminRooms(branchId)).emit(event, data);
}

/** Emit to a specific customer's socket room (used when the app is open). */
function emitUser(userId, event, data) {
  if (io) io.to(`user:${userId}`).emit(event, data);
}

/** Send a push notification to a customer's device via Expo. Never throws. */
async function pushToUser(userId, title, body, data = {}) {
  const user = q.get('SELECT push_token FROM users WHERE id = ?', userId);
  if (user) await sendPush([user.push_token], title, body, data);
}

module.exports = { setIO, notifyAdmins, emitAdmins, emitUser, pushToUser };
