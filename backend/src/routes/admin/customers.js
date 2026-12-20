const express = require('express');
const { q } = require('../../db');
const { parse, z, bool, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');
const { adminBranch, requireSuper, isSuper } = require('../../lib/branches');

const router = express.Router();

// Order stats are aggregated once and joined (was 3 sub-queries for every customer row).
const orderStats = `
  SELECT user_id, COUNT(*) AS order_count,
         COALESCE(SUM(CASE WHEN status = 'DELIVERED' THEN total END), 0) AS total_spent,
         MAX(created_at) AS last_order_at
    FROM orders`;
const customerCols = `u.*, COALESCE(s.order_count, 0) AS order_count, COALESCE(s.total_spent, 0) AS total_spent, s.last_order_at,
  (SELECT name FROM branches WHERE id = u.branch_id) AS branch_name`;

const loadCustomer = (id) =>
  q.get(`SELECT ${customerCols} FROM users u LEFT JOIN (${orderStats} WHERE user_id = ? GROUP BY user_id) s ON s.user_id = u.id WHERE u.id = ?`, id, id);

// A branch's customers: those who chose it, plus anyone who has ordered from it.
const inBranch = '(u.branch_id = ? OR EXISTS (SELECT 1 FROM orders ob WHERE ob.user_id = u.id AND ob.branch_id = ?))';

router.get('/customers', (req, res) => {
  const { search } = req.query;
  const branchId = adminBranch(req);
  const params = [];
  const conds = [];
  if (search) {
    conds.push('(u.name LIKE ? OR u.mobile LIKE ? OR u.city LIKE ? OR u.pincode LIKE ?)');
    const s = `%${search}%`;
    params.push(s, s, s, s);
  }
  if (branchId) {
    conds.push(inBranch);
    params.push(branchId, branchId);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  // Pick the page of customers first, then aggregate orders for just those customers.
  const rows = q.all(
    `WITH page AS (SELECT * FROM users u ${where} ORDER BY u.created_at DESC LIMIT 500)
     SELECT ${customerCols} FROM page u
       LEFT JOIN (${orderStats} WHERE user_id IN (SELECT id FROM page) GROUP BY user_id) s ON s.user_id = u.id
      ORDER BY u.created_at DESC`,
    ...params
  );
  res.json({ customers: rows.map(fmt.user) });
});

router.get('/customers/:id', (req, res) => {
  const row = loadCustomer(Number(req.params.id));
  if (!row) throw new HttpError(404, 'Customer not found');
  // A manager sees the customer's orders at their branch only.
  const branchId = isSuper(req.admin) ? null : req.admin.branch_id;
  if (branchId && !q.get(`SELECT 1 FROM users u WHERE u.id = ? AND ${inBranch}`, row.id, branchId, branchId)) {
    throw new HttpError(404, 'Customer not found');
  }
  const orders = q.all(
    `SELECT o.*, b.name AS branch_name FROM orders o LEFT JOIN branches b ON b.id = o.branch_id
      WHERE o.user_id = ? ${branchId ? 'AND o.branch_id = ?' : ''} ORDER BY o.created_at DESC`,
    row.id, ...(branchId ? [branchId] : [])
  ).map((o) => fmt.order(o));
  res.json({ customer: fmt.user(row), orders });
});

router.patch('/customers/:id', requireSuper, (req, res) => {
  const b = parse(z.object({ isActive: bool }), req.body);
  q.run('UPDATE users SET is_active = ? WHERE id = ?', b.isActive, Number(req.params.id));
  const row = loadCustomer(Number(req.params.id));
  if (!row) throw new HttpError(404, 'Customer not found');
  res.json({ customer: fmt.user(row) });
});

module.exports = router;
