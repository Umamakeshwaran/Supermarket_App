const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { q, getSettings, DEFAULT_SETTINGS } = require('../../db');
const { sign, requireAdmin } = require('../../middleware/auth');
const { parse, z, HttpError } = require('../../lib/http');
const { istDate, addDays, sqlIstDate, istRangeUtc } = require('../../lib/time');
const { adminBranch, requireSuper, allBranches } = require('../../lib/branches');
const { lastSync } = require('../../lib/inventorySync');

/** What the dashboard and app need to know about the signed-in admin. */
const adminOut = (a) => ({
  id: a.id, name: a.name, email: a.email,
  role: a.role || 'SUPER_ADMIN',
  branchId: a.branch_id ?? null,
  branchName: a.branch_name ?? null,
});

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/login', loginLimiter, (req, res) => {
  const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) }), req.body);
  const admin = q.get('SELECT a.*, b.name AS branch_name FROM admins a LEFT JOIN branches b ON b.id = a.branch_id WHERE lower(a.email) = ?', body.email);
  if (!admin || !bcrypt.compareSync(body.password, admin.password_hash)) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  if (admin.role !== 'SUPER_ADMIN' && !admin.branch_id) throw new HttpError(403, 'Your account has no branch assigned. Ask the Super Admin.');
  res.json({ token: sign({ sub: admin.id, role: 'admin' }), admin: adminOut(admin) });
});

router.use(requireAdmin);

const { invalidate, invalidateOnWrite } = require('../../lib/cache');
// Any successful admin change to the catalogue or settings refreshes the cached copies.
router.use(['/categories', '/products', '/offers', '/inventory', '/uploads', '/branches'], invalidateOnWrite('catalog'));
router.use('/branches', invalidateOnWrite('branches'));

router.get('/me', (req, res) => res.json({ admin: adminOut(req.admin) }));

// The Mohana Mart app sends this after an admin signs in on a phone (null on sign-out).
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

// Delivery partners get their own deliveries and nothing else of the admin API.
router.use('/my-deliveries', require('./myDeliveries'));
router.use((req, res, next) => {
  if (!['SUPER_ADMIN', 'BRANCH_MANAGER'].includes(req.admin.role)) return res.status(403).json({ error: 'Your login is for deliveries. Open the Mohana Mart app to see them.' });
  next();
});

// Dashboard for one branch (?branch=, or a manager's own branch) or all branches together.
router.get('/dashboard', (req, res) => {
  const branchId = adminBranch(req);
  const today = istDate();
  const todayRange = istRangeUtc(today, today);
  const delivered = "status = 'DELIVERED'";
  const notCancelled = "status != 'CANCELLED'";
  const ob = branchId ? ' AND branch_id = ?' : ''; // orders of the branch
  const B = branchId ? [branchId] : [];
  const stockFrom = `FROM branch_products bp JOIN products p ON p.id = bp.product_id
                      WHERE p.is_active = 1 AND bp.is_available = 1${branchId ? ' AND bp.branch_id = ?' : ''}`;
  const one = (sql, ...a) => Object.values(q.get(sql, ...a))[0] || 0;
  const stats = {
    totalSales: one(`SELECT COALESCE(SUM(total),0) FROM orders WHERE ${delivered}${ob}`, ...B),
    todaySales: one(`SELECT COALESCE(SUM(total),0) FROM orders WHERE created_at >= ? AND created_at < ? AND ${notCancelled}${ob}`, ...todayRange, ...B),
    todayOrders: one(`SELECT COUNT(*) FROM orders WHERE created_at >= ? AND created_at < ?${ob}`, ...todayRange, ...B),
    newOrders: one(`SELECT COUNT(*) FROM orders WHERE status = 'PENDING'${ob}`, ...B),
    pendingDeliveries: one(`SELECT COUNT(*) FROM orders WHERE status IN ('CONFIRMED','PREPARING','OUT_FOR_DELIVERY')${ob}`, ...B),
    registeredCustomers: one(`SELECT COUNT(*) FROM users${branchId ? ' WHERE branch_id = ?' : ''}`, ...B),
    lowStockProducts: one(`SELECT COUNT(*) ${stockFrom} AND bp.stock > 0 AND bp.stock <= bp.low_stock_threshold`, ...B),
    outOfStockProducts: one(`SELECT COUNT(*) ${stockFrom} AND bp.stock <= 0`, ...B),
    paymentsPending: one(`SELECT COALESCE(SUM(total),0) FROM orders WHERE status = 'DELIVERED' AND payment_status = 'PENDING'${ob}`, ...B),
  };
  const last7 = q.all(
    `SELECT ${sqlIstDate('created_at')} AS day, COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales
       FROM orders WHERE created_at >= ? AND created_at < ? AND ${notCancelled}${ob}
      GROUP BY day ORDER BY day`,
    ...istRangeUtc(addDays(today, -6), today), ...B
  );
  const byDay = new Map(last7.map((d) => [d.day, d]));
  const series = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6);
    return byDay.get(day) || { day, orders: 0, sales: 0 };
  });
  const recentOrders = q.all(
    `SELECT o.id, o.order_no, o.contact_name, o.total, o.status, o.delivery_type, o.payment_status, o.created_at, o.branch_id, b.name AS branch_name
       FROM orders o LEFT JOIN branches b ON b.id = o.branch_id
      ${branchId ? 'WHERE o.branch_id = ?' : ''} ORDER BY o.created_at DESC LIMIT 8`,
    ...B
  );
  const lowStock = q.all(
    `SELECT p.id, p.name, bp.stock, bp.low_stock_threshold, p.unit, p.emoji, bp.branch_id, b.name AS branch_name
       ${stockFrom.replace('FROM branch_products bp', 'FROM branch_products bp JOIN branches b ON b.id = bp.branch_id')}
        AND bp.stock <= bp.low_stock_threshold ORDER BY bp.stock ASC, p.name LIMIT 10`,
    ...B
  );
  // Side-by-side figures for every branch (Super Admin, all-branches view).
  let byBranch = [];
  if (!branchId) {
    const range = todayRange;
    const orderStats = new Map(q.all(
      `SELECT branch_id,
              COALESCE(SUM(CASE WHEN status = 'DELIVERED' THEN total END),0) AS total_sales,
              COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? AND status != 'CANCELLED' THEN total END),0) AS today_sales,
              SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS today_orders,
              SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS new_orders,
              SUM(CASE WHEN status IN ('CONFIRMED','PREPARING','OUT_FOR_DELIVERY') THEN 1 ELSE 0 END) AS pending_deliveries
         FROM orders GROUP BY branch_id`,
      ...range, ...range
    ).map((r) => [r.branch_id, r]));
    const stockStats = new Map(q.all(
      `SELECT bp.branch_id,
              SUM(CASE WHEN bp.stock > 0 AND bp.stock <= bp.low_stock_threshold THEN 1 ELSE 0 END) AS low_stock,
              SUM(CASE WHEN bp.stock <= 0 THEN 1 ELSE 0 END) AS out_of_stock,
              COUNT(*) AS products
         FROM branch_products bp JOIN products p ON p.id = bp.product_id
        WHERE p.is_active = 1 AND bp.is_available = 1 GROUP BY bp.branch_id`
    ).map((r) => [r.branch_id, r]));
    byBranch = allBranches().map((b) => {
      const o = orderStats.get(b.id) || {};
      const st = stockStats.get(b.id) || {};
      return {
        branchId: b.id, name: b.name, area: b.area, isActive: !!b.is_active,
        totalSales: o.total_sales || 0, todaySales: o.today_sales || 0, todayOrders: o.today_orders || 0,
        newOrders: o.new_orders || 0, pendingDeliveries: o.pending_deliveries || 0,
        products: st.products || 0, lowStock: st.low_stock || 0, outOfStock: st.out_of_stock || 0,
      };
    });
  }
  res.json({ branchId, stats, last7: series, recentOrders, lowStock, byBranch, lastSync: lastSync() });
});

// A branch manager sees only their branch's alerts; the Super Admin sees all (or one branch with ?branch=).
function notifScope(req) {
  const branchId = adminBranch(req);
  return branchId ? { where: 'branch_id = ?', args: [branchId] } : { where: 'id IS NOT NULL', args: [] };
}

router.get('/notifications', (req, res) => {
  const sc = notifScope(req);
  const rows = q.all(
    `SELECT n.*, b.name AS branch_name FROM admin_notifications n LEFT JOIN branches b ON b.id = n.branch_id
      WHERE n.${sc.where} ORDER BY n.id DESC LIMIT 100`,
    ...sc.args
  );
  const unread = q.get(`SELECT COUNT(*) AS n FROM admin_notifications WHERE is_read = 0 AND ${sc.where}`, ...sc.args).n;
  res.json({ notifications: rows, unread });
});

router.post('/notifications/read', (req, res) => {
  const body = parse(z.object({ ids: z.array(z.number().int()).optional() }), req.body || {});
  const sc = notifScope(req);
  if (body.ids && body.ids.length) {
    q.run(`UPDATE admin_notifications SET is_read = 1 WHERE ${sc.where} AND id IN (${body.ids.map(() => '?').join(',')})`, ...sc.args, ...body.ids);
  } else {
    q.run(`UPDATE admin_notifications SET is_read = 1 WHERE ${sc.where}`, ...sc.args);
  }
  res.json({ ok: true });
});

router.get('/settings', (req, res) => res.json({ settings: getSettings() }));

router.put('/settings', requireSuper, (req, res) => {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const body = parse(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), req.body);
  if ('return_home_minutes' in body) {
    const m = Number(body.return_home_minutes);
    if (typeof body.return_home_minutes === 'boolean' || !Number.isInteger(m) || m < 1 || m > 120) throw new HttpError(400, 'Return to Home must be a whole number of minutes from 1 to 120');
    body.return_home_minutes = m;
  }
  for (const [k, v] of Object.entries(body)) {
    if (!allowed.includes(k)) continue;
    if (/_time$/.test(k) && !/^\d{2}:\d{2}$/.test(String(v))) throw new HttpError(400, `${k} must be HH:MM`);
    q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
  }
  invalidate('settings'); // before reading back, so the response has the new values
  res.json({ settings: getSettings() });
});

router.use(require('./branches'));
router.use(require('./catalog'));
router.use(require('./inventorySync'));
router.use(require('./orders'));
router.use(require('./customers'));
router.use(require('./reports'));

module.exports = router;
