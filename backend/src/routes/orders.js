const express = require('express');
const { q } = require('../db');
const { requireCustomer } = require('../middleware/auth');
const { parse, z, HttpError } = require('../lib/http');
const orders = require('../lib/orders');
const fmt = require('../lib/format');

const router = express.Router();
router.use(requireCustomer);

const items = z
  .array(z.object({ productId: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1).max(100) }))
  .min(1, 'Your cart is empty')
  .max(100);

router.post('/quote', (req, res) => {
  const body = parse(z.object({ items, deliveryType: z.enum(['IMMEDIATE', 'REGULAR']).default('REGULAR') }), req.body);
  res.json({ quote: orders.quoteResponse(orders.quote(body.items, body.deliveryType)) });
});

router.post('/', (req, res) => {
  const body = parse(
    z
      .object({
        items,
        deliveryType: z.enum(['IMMEDIATE', 'REGULAR']),
        deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        slotId: z.coerce.number().int().positive().optional(),
        paymentPreference: z.enum(['COD', 'UPI']).default('COD'),
        notes: z.string().trim().max(300).optional(),
        expectedTotal: z.number().optional(),
      })
      .refine((b) => b.deliveryType === 'IMMEDIATE' || (b.deliveryDate && b.slotId), {
        message: 'Please choose a delivery date and time slot',
      }),
    req.body
  );
  const order = orders.placeOrder(req.user, body);
  res.status(201).json({ order });
});

router.get('/', (req, res) => {
  const rows = q.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 200', req.user.id);
  const itemsByOrder = new Map();
  if (rows.length) {
    const all = q.all(
      `SELECT * FROM order_items WHERE order_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`,
      ...rows.map((r) => r.id)
    );
    for (const it of all) {
      if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
      itemsByOrder.get(it.order_id).push(it);
    }
  }
  res.json({ orders: rows.map((r) => fmt.order(r, itemsByOrder.get(r.id) || [])) });
});

router.get('/:id', (req, res) => {
  const order = orders.loadOrder(Number(req.params.id));
  if (!order || order.userId !== req.user.id) throw new HttpError(404, 'Order not found');
  res.json({ order });
});

router.post('/:id/cancel', (req, res) => {
  const body = parse(z.object({ reason: z.string().trim().max(200).optional() }), req.body || {});
  const existing = q.get('SELECT user_id FROM orders WHERE id = ?', Number(req.params.id));
  if (!existing || existing.user_id !== req.user.id) throw new HttpError(404, 'Order not found');
  const order = orders.changeStatus(Number(req.params.id), 'CANCELLED', {
    actor: 'customer',
    note: body.reason || 'Cancelled by customer',
    isCustomer: true,
  });
  res.json({ order });
});

module.exports = router;
