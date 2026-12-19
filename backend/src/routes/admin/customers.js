const express = require('express');
const { q } = require('../../db');
const { parse, z, bool, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');

const router = express.Router();

// Order stats are aggregated once and joined (was 3 sub-queries for every customer row).
const orderStats = `
  SELECT user_id, COUNT(*) AS order_count,
         COALESCE(SUM(CASE WHEN status = 'DELIVERED' THEN total END), 0) AS total_spent,
         MAX(created_at) AS last_order_at
    FROM orders`;
const customerCols = `u.*, COALESCE(s.order_count, 0) AS order_count, COALESCE(s.total_spent, 0) AS total_spent, s.last_order_at`;

const loadCustomer = (id) =>
  q.get(`SELECT ${customerCols} FROM users u LEFT JOIN (${orderStats} WHERE user_id = ? GROUP BY user_id) s ON s.user_id = u.id WHERE u.id = ?`, id, id);

router.get('/customers', (req, res) => {
  const { search } = req.query;
  const params = [];
  let where = '';
  if (search) {
    where = 'WHERE u.name LIKE ? OR u.mobile LIKE ? OR u.city LIKE ? OR u.pincode LIKE ?';
    const s = `%${search}%`;
    params.push(s, s, s, s);
  }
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
  const orders = q.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', row.id).map((o) => fmt.order(o));
  res.json({ customer: fmt.user(row), orders });
});

router.patch('/customers/:id', (req, res) => {
  const b = parse(z.object({ isActive: bool }), req.body);
  q.run('UPDATE users SET is_active = ? WHERE id = ?', b.isActive, Number(req.params.id));
  const row = loadCustomer(Number(req.params.id));
  if (!row) throw new HttpError(404, 'Customer not found');
  res.json({ customer: fmt.user(row) });
});

module.exports = router;
