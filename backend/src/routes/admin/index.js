const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { q, getSettings, DEFAULT_SETTINGS } = require('../../db');
const { sign, requireAdmin } = require('../../middleware/auth');
const { parse, z, HttpError } = require('../../lib/http');
const { istDate, addDays, sqlIstDate, istRangeUtc } = require('../../lib/time');

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/login', loginLimiter, (req, res) => {
  const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) }), req.body);
  const admin = q.get('SELECT * FROM admins WHERE lower(email) = ?', body.email);
  if (!admin || !bcrypt.compareSync(body.password, admin.password_hash)) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  res.json({ token: sign({ sub: admin.id, role: 'admin' }), admin: { id: admin.id, name: admin.name, email: admin.email } });
});

router.use(requireAdmin);

const { invalidate, invalidateOnWrite } = require('../../lib/cache');
// Any successful admin change to the catalogue or settings refreshes the cached copies.
router.use(['/categories', '/products', '/offers', '/inventory', '/uploads'], invalidateOnWrite('catalog'));

router.get('/me', (req, res) => res.json({ admin: req.admin }));

// The MPMart app sends this after an admin signs in on a phone (null on sign-out).
router.put('/me/push-token', (req, res) => {
  const b = parse(z.object({ token: z.string().trim().max(200).nullable() }), req.body);
  // A phone gets one person's alerts: drop this token from anyone who used the phone before.
  if (b.token) {
    q.run('UPDATE admins SET push_token = NULL WHERE push_token = ? AND id != ?', b.token, req.admin.id);
    q.run('UPDATE users SET push_token = NULL WHERE push_token = ?', b.token);
  }
  q.run('UPDATE admins SET push_token = ? WHERE id = ?', b.token, req.admin.id);
  res.json({ ok: true });
});

router.put('/me/password', (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8, 'Use at least 8 characters') }), req.body);
  const row = q.get('SELECT password_hash FROM admins WHERE id = ?', req.admin.id);
  if (!bcrypt.compareSync(body.currentPassword, row.password_hash)) throw new HttpError(400, 'Current password is incorrect');
  q.run('UPDATE admins SET password_hash = ? WHERE id = ?', bcrypt.hashSync(body.newPassword, 10), req.admin.id);
  res.json({ ok: true });
});

router.get('/dashboard', (req, res) => {
  const today = istDate();
  const todayRange = istRangeUtc(today, today);
  const delivered = "status = 'DELIVERED'";
  const notCancelled = "status != 'CANCELLED'";
  const one = (sql, ...a) => Object.values(q.get(sql, ...a))[0] || 0;
  const stats = {
    totalSales: one(`SELECT COALESCE(SUM(total),0) FROM orders WHERE ${delivered}`),
    todaySales: one(`SELECT COALESCE(SUM(total),0) FROM orders WHERE created_at >= ? AND created_at < ? AND ${notCancelled}`, ...todayRange),
    todayOrders: one('SELECT COUNT(*) FROM orders WHERE created_at >= ? AND created_at < ?', ...todayRange),
    newOrders: one("SELECT COUNT(*) FROM orders WHERE status = 'PENDING'"),
    pendingDeliveries: one("SELECT COUNT(*) FROM orders WHERE status IN ('CONFIRMED','PREPARING','OUT_FOR_DELIVERY')"),
    registeredCustomers: one('SELECT COUNT(*) FROM users'),
    lowStockProducts: one('SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock > 0 AND stock <= low_stock_threshold'),
    outOfStockProducts: one('SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock <= 0'),
    paymentsPending: one("SELECT COALESCE(SUM(total),0) FROM orders WHERE status = 'DELIVERED' AND payment_status = 'PENDING'"),
  };
  const last7 = q.all(
    `SELECT ${sqlIstDate('created_at')} AS day, COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales
       FROM orders WHERE created_at >= ? AND created_at < ? AND ${notCancelled}
      GROUP BY day ORDER BY day`,
    ...istRangeUtc(addDays(today, -6), today)
  );
  const byDay = new Map(last7.map((d) => [d.day, d]));
  const series = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6);
    return byDay.get(day) || { day, orders: 0, sales: 0 };
  });
  const recentOrders = q.all(
    'SELECT id, order_no, contact_name, total, status, delivery_type, payment_status, created_at FROM orders ORDER BY created_at DESC LIMIT 8'
  );
  const lowStock = q.all(
    `SELECT id, name, stock, low_stock_threshold, unit, emoji FROM products
      WHERE is_active = 1 AND stock <= low_stock_threshold ORDER BY stock ASC LIMIT 10`
  );
  res.json({ stats, last7: series, recentOrders, lowStock });
});

router.get('/notifications', (req, res) => {
  const rows = q.all('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 100');
  const unread = q.get('SELECT COUNT(*) AS n FROM admin_notifications WHERE is_read = 0').n;
  res.json({ notifications: rows, unread });
});

router.post('/notifications/read', (req, res) => {
  const body = parse(z.object({ ids: z.array(z.number().int()).optional() }), req.body || {});
  if (body.ids && body.ids.length) {
    q.run(`UPDATE admin_notifications SET is_read = 1 WHERE id IN (${body.ids.map(() => '?').join(',')})`, ...body.ids);
  } else {
    q.run('UPDATE admin_notifications SET is_read = 1');
  }
  res.json({ ok: true });
});

router.get('/settings', (req, res) => res.json({ settings: getSettings() }));

router.put('/settings', (req, res) => {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const body = parse(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), req.body);
  for (const [k, v] of Object.entries(body)) {
    if (!allowed.includes(k)) continue;
    if (/_time$/.test(k) && !/^\d{2}:\d{2}$/.test(String(v))) throw new HttpError(400, `${k} must be HH:MM`);
    q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
  }
  invalidate('settings'); // before reading back, so the response has the new values
  res.json({ settings: getSettings() });
});

router.use(require('./catalog'));
router.use(require('./orders'));
router.use(require('./customers'));
router.use(require('./reports'));

module.exports = router;
