const express = require('express');
const { q } = require('../../db');
const { parse, z, bool, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');

const router = express.Router();

const customerSelect = `
  SELECT u.*,
    (SELECT COUNT(*) FROM orders WHERE user_id = u.id) AS order_count,
    (SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id = u.id AND status = 'DELIVERED') AS total_spent,
    (SELECT MAX(created_at) FROM orders WHERE user_id = u.id) AS last_order_at
  FROM users u`;

router.get('/customers', (req, res) => {
  const { search } = req.query;
  const params = [];
  let where = '';
  if (search) {
    where = 'WHERE u.name LIKE ? OR u.mobile LIKE ? OR u.city LIKE ? OR u.pincode LIKE ?';
    const s = `%${search}%`;
    params.push(s, s, s, s);
  }
  const rows = q.all(`${customerSelect} ${where} ORDER BY u.created_at DESC LIMIT 500`, ...params);
  res.json({ customers: rows.map(fmt.user) });
});

router.get('/customers/:id', (req, res) => {
  const row = q.get(`${customerSelect} WHERE u.id = ?`, Number(req.params.id));
  if (!row) throw new HttpError(404, 'Customer not found');
  const orders = q.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', row.id).map((o) => fmt.order(o));
  res.json({ customer: fmt.user(row), orders });
});

router.patch('/customers/:id', (req, res) => {
  const b = parse(z.object({ isActive: bool }), req.body);
  q.run('UPDATE users SET is_active = ? WHERE id = ?', b.isActive, Number(req.params.id));
  res.json({ customer: fmt.user(q.get(`${customerSelect} WHERE u.id = ?`, Number(req.params.id))) });
});

module.exports = router;
