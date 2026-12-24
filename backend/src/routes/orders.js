const express = require('express');
const { q } = require('../db');
const { requireCustomer } = require('../middleware/auth');
const { parse, z, HttpError } = require('../lib/http');
const orders = require('../lib/orders');
const fmt = require('../lib/format');
const { loadTracking, trackingRow, broadcast } = require('../lib/tracking');
const { emitStaff } = require('../lib/notify');
const { requestBranch } = require('../lib/branches');

const router = express.Router();
router.use(requireCustomer);

const items = z
  .array(z.object({ productId: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1).max(100) }))
  .min(1, 'Your cart is empty')
  .max(100);

router.post('/quote', (req, res) => {
  const body = parse(z.object({ items, deliveryType: z.enum(['IMMEDIATE', 'REGULAR']).default('REGULAR') }), req.body);
  const branch = requestBranch(req, { userBranchId: req.user.branch_id });
  res.json({ quote: orders.quoteResponse(orders.quote(body.items, body.deliveryType, undefined, branch.id)) });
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
        branchId: z.coerce.number().int().positive().optional(),
      })
      .refine((b) => b.deliveryType === 'IMMEDIATE' || (b.deliveryDate && b.slotId), {
        message: 'Please choose a delivery date and time slot',
      }),
    req.body
  );
  // Every order belongs to the branch the customer is shopping from.
  if (body.branchId) req.headers['x-branch-id'] = String(body.branchId);
  const branch = requestBranch(req, { userBranchId: req.user.branch_id });
  const order = orders.placeOrder(req.user, body, branch);
  res.status(201).json({ order });
});

router.get('/', (req, res) => {
  const rows = q.all(
    'SELECT o.*, b.name AS branch_name FROM orders o LEFT JOIN branches b ON b.id = o.branch_id WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 200',
    req.user.id
  );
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

/** The customer's own order row, or "not found". */
function own(req) {
  const o = q.get('SELECT id, user_id, status, partner_id FROM orders WHERE id = ?', Number(req.params.id));
  if (!o || o.user_id !== req.user.id) throw new HttpError(404, 'Order not found');
  return o;
}

// Live map: partner, distance and arrival time. The position is included only while the order is out for delivery.
router.get('/:id/tracking', (req, res) => res.json({ tracking: loadTracking(own(req).id) }));

// The customer marks their door on the map for this order (and for their next ones).
router.put('/:id/pin', (req, res) => {
  const b = parse(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  const o = own(req);
  if (['DELIVERED', 'CANCELLED'].includes(o.status)) throw new HttpError(409, 'This order is already closed');
  q.run('UPDATE orders SET dest_lat = ?, dest_lng = ?, nearby_notified_at = NULL WHERE id = ?', b.lat, b.lng, o.id);
  q.run('UPDATE users SET pin_lat = ?, pin_lng = ? WHERE id = ?', b.lat, b.lng, req.user.id);
  if (o.partner_id) emitStaff(o.partner_id, 'deliveries:changed', {});
  res.json({ tracking: broadcast(trackingRow(o.id)) });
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
