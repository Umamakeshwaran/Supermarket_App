// Delivery partners: their own deliveries only. Mounted before the rest of the admin API, which partners cannot use.
const express = require('express');
const { q } = require('../../db');
const { parse, z, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');
const orders = require('../../lib/orders');
const tracking = require('../../lib/tracking');
const { istDate, istRangeUtc } = require('../../lib/time');

const router = express.Router();
router.use((req, res, next) => {
  if (req.admin.role !== 'DELIVERY_PARTNER') return res.status(403).json({ error: 'Only delivery partners have a delivery list' });
  next();
});

/** The partner's own order, or "not found" (also when it was given to someone else meanwhile). */
function mine(req) {
  const o = q.get('SELECT * FROM orders WHERE id = ? AND partner_id = ?', Number(req.params.id), req.admin.id);
  if (!o) throw new HttpError(404, 'This delivery is no longer assigned to you');
  return o;
}
const out = (id) => orders.loadOrder(id);

router.get('/', (req, res) => {
  const active = q.all(
    `SELECT id FROM orders WHERE partner_id = ? AND status IN ('PENDING','CONFIRMED','PREPARING','OUT_FOR_DELIVERY')
      ORDER BY status = 'OUT_FOR_DELIVERY' DESC, delivery_date, delivery_type = 'IMMEDIATE' DESC, slot_label, id`,
    req.admin.id
  );
  const today = istDate();
  // Finished ones: just enough to check the day's collection, without the customer's details.
  const done = q.all(
    `SELECT id, order_no, total, payment_status, payment_method, updated_at FROM orders
      WHERE partner_id = ? AND status = 'DELIVERED' AND updated_at >= ? AND updated_at < ? ORDER BY updated_at DESC`,
    req.admin.id, ...istRangeUtc(today, today)
  );
  res.json({
    deliveries: active.map((r) => out(r.id)),
    delivered: done.map((r) => ({ id: r.id, orderNo: r.order_no, total: r.total, paymentStatus: r.payment_status, paymentMethod: r.payment_method, at: r.updated_at })),
  });
});

router.post('/location', (req, res) => {
  const b = parse(z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().nullable().optional(),
  }), req.body);
  // A very rough position (indoors, no GPS yet) would make the map jump: wait for a better one.
  if (b.accuracy && b.accuracy > 500) {
    return res.json({ active: q.get("SELECT COUNT(*) AS n FROM orders WHERE partner_id = ? AND status = 'OUT_FOR_DELIVERY'", req.admin.id).n, ignored: true });
  }
  res.json({ active: tracking.updateLocation(req.admin.id, b) });
});

router.post('/:id/start', (req, res) => {
  const o = mine(req);
  if (o.status === 'PENDING') throw new HttpError(409, 'The store has not confirmed this order yet');
  orders.changeStatus(o.id, 'OUT_FOR_DELIVERY', { actor: req.admin.name });
  res.json({ order: out(o.id) });
});

router.post('/:id/nearby', (req, res) => {
  const o = mine(req);
  if (o.status !== 'OUT_FOR_DELIVERY') throw new HttpError(409, 'Start the delivery first');
  res.json({ sent: tracking.notifyNearby(tracking.trackingRow(o.id)) });
});

// Delivered, with how the customer paid (left out when nothing was collected, or it was paid already).
router.post('/:id/delivered', (req, res) => {
  const b = parse(z.object({ paymentMethod: z.enum(['COD', 'UPI']).optional() }), req.body || {});
  const o = mine(req);
  if (!['OUT_FOR_DELIVERY', 'DELIVERED'].includes(o.status)) throw new HttpError(409, 'Start the delivery first');
  if (b.paymentMethod && o.payment_status !== 'PAID') orders.recordPayment(o.id, { paymentStatus: 'PAID', paymentMethod: b.paymentMethod }, req.admin.name);
  orders.changeStatus(o.id, 'DELIVERED', { actor: req.admin.name });
  const done = q.get('SELECT * FROM orders WHERE id = ?', o.id);
  res.json({ order: fmt.order(done) });
});

module.exports = router;
