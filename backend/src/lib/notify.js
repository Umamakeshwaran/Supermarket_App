// Real-time admin notifications (Socket.IO) and customer push notifications (Expo Push API).
const config = require('../config');
const { q } = require('../db');

let io = null;

function setIO(instance) {
  io = instance;
}

/** Persist an admin notification and broadcast it to every connected admin dashboard. */
function notifyAdmins({ type, title, body, orderId = null, productId = null, payload = {} }) {
  const info = q.run(
    'INSERT INTO admin_notifications (type, title, body, order_id, product_id) VALUES (?, ?, ?, ?, ?)',
    type, title, body, orderId, productId
  );
  const notification = q.get('SELECT * FROM admin_notifications WHERE id = ?', info.lastInsertRowid);
  if (io) io.to('admins').emit('notification', { ...notification, payload });
  return notification;
}

/** Broadcast a non-persisted event to admins (e.g. order list refresh). */
function emitAdmins(event, data) {
  if (io) io.to('admins').emit(event, data);
}

/** Emit to a specific customer's socket room (used when the app is open). */
function emitUser(userId, event, data) {
  if (io) io.to(`user:${userId}`).emit(event, data);
}

/** Send a push notification to a customer's device via Expo. Never throws. */
async function pushToUser(userId, title, body, data = {}) {
  try {
    const user = q.get('SELECT push_token FROM users WHERE id = ?', userId);
    const token = user && user.push_token;
    if (!token || !/^Expo(nent)?PushToken\[/.test(token)) return;
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (config.expoAccessToken) headers.Authorization = `Bearer ${config.expoAccessToken}`;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({ to: token, title, body, data, sound: 'default', channelId: 'orders' }),
    });
    if (!res.ok) console.warn('Expo push failed', res.status, await res.text());
  } catch (err) {
    console.warn('Expo push error', err.message);
  }
}

module.exports = { setIO, notifyAdmins, emitAdmins, emitUser, pushToUser };
