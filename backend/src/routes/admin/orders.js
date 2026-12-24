// Admin: orders, delivery schedule, payment recording, delivery slots and closed dates.
const express = require('express');
const { q } = require('../../db');
const { parse, z, bool, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');
const orders = require('../../lib/orders');
const { liveDeliveries } = require('../../lib/tracking');
const { regularSchedule } = require('../../lib/delivery');
const { emitAdmins, emitUser, pushToUser } = require('../../lib/notify');
const { istDayStartUtc, addDays } = require('../../lib/time');
const { adminBranch, assertBranchAccess, requireSuper, getBranch } = require('../../lib/branches');

/** Load an order's row and refuse it to a manager of another branch. */
function scopedOrder(req, id) {
  const o = q.get('SELECT * FROM orders WHERE id = ?', id);
  if (!o) throw new HttpError(404, 'Order not found');
  assertBranchAccess(req, o.branch_id);
  return o;
}

const router = express.Router();
const isYmd = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));


router.get('/orders', (req, res) => {
  const { status, search, deliveryType, paymentStatus, date, from, to, page = 1, pageSize = 25 } = req.query;
  const branchId = adminBranch(req);
  const where = ['1=1'];
  const params = [];
  if (branchId) { where.push('o.branch_id = ?'); params.push(branchId); }
  if (status) {
    const list = String(status).split(',');
    where.push(`o.status IN (${list.map(() => '?').join(',')})`);
    params.push(...list);
  }
  if (deliveryType) { where.push('o.delivery_type = ?'); params.push(deliveryType); }
  if (paymentStatus) { where.push('o.payment_status = ?'); params.push(paymentStatus); }
  if (date) { where.push('o.delivery_date = ?'); params.push(date); }
  if (isYmd(from)) { where.push('o.created_at >= ?'); params.push(istDayStartUtc(from)); }
  if (isYmd(to)) { where.push('o.created_at < ?'); params.push(istDayStartUtc(addDays(to, 1))); }
  if (search) {
    where.push('(o.order_no LIKE ? OR o.contact_name LIKE ? OR o.contact_mobile LIKE ?)');
    const s = `%${search}%`;
    params.push(s, s, s);
  }
  const size = Math.min(100, Math.max(1, Number(pageSize)));
  const offset = (Math.max(1, Number(page)) - 1) * size;
  const total = q.get(`SELECT COUNT(*) AS n FROM orders o WHERE ${where.join(' AND ')}`, ...params).n;
  const rows = q.all(
    `SELECT o.*, b.name AS branch_name FROM orders o LEFT JOIN branches b ON b.id = o.branch_id
      WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
    ...params, size, offset
  );
  const counts = Object.fromEntries(
    q.all(`SELECT status, COUNT(*) AS n FROM orders ${branchId ? 'WHERE branch_id = ?' : ''} GROUP BY status`, ...(branchId ? [branchId] : []))
      .map((r) => [r.status, r.n])
  );
  res.json({ orders: rows.map((r) => fmt.order(r)), total, page: Number(page), pageSize: size, counts });
});

router.get('/orders/:id', (req, res) => {
  scopedOrder(req, Number(req.params.id));
  const order = orders.loadOrder(Number(req.params.id));
  const customer = fmt.user(
    q.get(
      `SELECT u.*, (SELECT COUNT(*) FROM orders WHERE user_id = u.id) AS order_count,
              (SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id = u.id AND status = 'DELIVERED') AS total_spent
         FROM users u WHERE u.id = ?`,
      order.userId
    )
  );
  res.json({ order, customer, allowedNext: orders.TRANSITIONS[order.status] });
});

router.patch('/orders/:id/status', (req, res) => {
  const b = parse(z.object({ status: z.enum(orders.STATUSES), note: z.string().trim().max(200).optional() }), req.body);
  scopedOrder(req, Number(req.params.id));
  const order = orders.changeStatus(Number(req.params.id), b.status, { actor: req.admin.name, note: b.note });
  res.json({ order });
});

router.patch('/orders/:id/schedule', (req, res) => {
  const b = parse(
    z.object({
      deliveryType: z.enum(['IMMEDIATE', 'REGULAR']),
      deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slotId: z.coerce.number().int().positive().nullable().optional(),
      etaMinutes: z.coerce.number().int().min(5).max(600).nullable().optional(),
      note: z.string().trim().max(200).optional(),
    }),
    req.body
  );
  const id = Number(req.params.id);
  const o = scopedOrder(req, id);
  if (['DELIVERED', 'CANCELLED'].includes(o.status)) throw new HttpError(409, 'This order is already closed');
  let slotLabel = null;
  if (b.deliveryType === 'REGULAR') {
    const slot = b.slotId && q.get('SELECT * FROM delivery_slots WHERE id = ?', b.slotId);
    if (!slot) throw new HttpError(400, 'Choose a delivery slot');
    slotLabel = `${slot.label} (${slot.start_time}–${slot.end_time})`;
  }
  q.run(
    `UPDATE orders SET delivery_type = ?, delivery_date = ?, slot_id = ?, slot_label = ?, eta_minutes = ?,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    b.deliveryType, b.deliveryDate, b.deliveryType === 'REGULAR' ? b.slotId : null, slotLabel,
    b.deliveryType === 'IMMEDIATE' ? b.etaMinutes || o.eta_minutes || 45 : null, id
  );
  const text = b.deliveryType === 'REGULAR' ? `${b.deliveryDate} ${slotLabel}` : `ASAP (~${b.etaMinutes || 45} min)`;
  q.run('INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)',
    id, o.status, `Delivery rescheduled to ${text}${b.note ? ` · ${b.note}` : ''}`, req.admin.name);
  const order = orders.loadOrder(id);
  pushToUser(o.user_id, `Order ${o.order_no} rescheduled`, `New delivery time: ${text}`, { orderId: id });
  emitAdmins('order:updated', { order }, o.branch_id);
  emitUser(o.user_id, 'order:updated', { order });
  res.json({ order });
});

router.patch('/orders/:id/payment', (req, res) => {
  const b = parse(
    z.object({
      paymentStatus: z.enum(['PENDING', 'PAID']),
      paymentMethod: z.enum(['COD', 'UPI']).optional(),
      reference: z.string().trim().max(100).optional(),
    }),
    req.body
  );
  const id = Number(req.params.id);
  const o = scopedOrder(req, id);
  res.json({ order: orders.recordPayment(o.id, b, req.admin.name) });
});

// ---------- Delivery partners & live deliveries ----------
router.patch('/orders/:id/partner', (req, res) => {
  const b = parse(z.object({ partnerId: z.coerce.number().int().positive().nullable() }), req.body);
  const o = scopedOrder(req, Number(req.params.id));
  res.json({ order: orders.assignPartner(o.id, b.partnerId, req.admin.name) });
});

/** Partners who can be given an order: of one branch (a manager's own, or ?branch=), or of all. */
router.get('/delivery/partners', (req, res) => {
  const branchId = adminBranch(req);
  const rows = q.all(
    `SELECT a.id, a.name, a.phone, a.branch_id,
            (SELECT COUNT(*) FROM orders o WHERE o.partner_id = a.id AND o.status = 'OUT_FOR_DELIVERY') AS out_now,
            (SELECT COUNT(*) FROM orders o WHERE o.partner_id = a.id AND o.status IN ('PENDING','CONFIRMED','PREPARING')) AS waiting
       FROM admins a WHERE a.role = 'DELIVERY_PARTNER' ${branchId ? 'AND a.branch_id = ?' : ''} ORDER BY a.name`,
    ...(branchId ? [branchId] : [])
  );
  res.json({ partners: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, branchId: r.branch_id, outNow: r.out_now, waiting: r.waiting })) });
});

router.get('/delivery/live', (req, res) => res.json({ deliveries: liveDeliveries(adminBranch(req)) }));

// ---------- Delivery slots & schedule ----------
const slotSchema = z.object({
  label: z.string().trim().min(2).max(40),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  capacity: z.coerce.number().int().min(1).max(1000),
  isActive: bool.default(true),
}).refine((s) => s.startTime < s.endTime, { message: 'End time must be after start time', path: ['endTime'] });
const slotOut = (s) => ({ id: s.id, label: s.label, startTime: s.start_time, endTime: s.end_time, capacity: s.capacity, isActive: !!s.is_active });

// Slots and closed dates apply to every branch; each branch has its own slot capacity.
router.get('/delivery/slots', (req, res) => {
  const branch = getBranch(adminBranch(req));
  res.json({
    slots: q.all('SELECT * FROM delivery_slots ORDER BY start_time').map(slotOut),
    closedDates: q.all("SELECT * FROM delivery_closed_dates WHERE date >= date('now', '-1 day') ORDER BY date"),
    schedule: regularSchedule(undefined, new Date(), branch),
    branchId: branch ? branch.id : null,
  });
});

router.post('/delivery/slots', requireSuper, (req, res) => {
  const b = parse(slotSchema, req.body);
  const info = q.run('INSERT INTO delivery_slots (label, start_time, end_time, capacity, is_active) VALUES (?, ?, ?, ?, ?)',
    b.label, b.startTime, b.endTime, b.capacity, b.isActive);
  res.status(201).json({ slot: slotOut(q.get('SELECT * FROM delivery_slots WHERE id = ?', info.lastInsertRowid)) });
});

router.put('/delivery/slots/:id', requireSuper, (req, res) => {
  const b = parse(slotSchema, req.body);
  const id = Number(req.params.id);
  q.run('UPDATE delivery_slots SET label = ?, start_time = ?, end_time = ?, capacity = ?, is_active = ? WHERE id = ?',
    b.label, b.startTime, b.endTime, b.capacity, b.isActive, id);
  const row = q.get('SELECT * FROM delivery_slots WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Slot not found');
  res.json({ slot: slotOut(row) });
});

router.delete('/delivery/slots/:id', requireSuper, (req, res) => {
  // Soft-disable keeps references from past orders valid.
  q.run('UPDATE delivery_slots SET is_active = 0 WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

router.post('/delivery/closed-dates', requireSuper, (req, res) => {
  const b = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().max(100).optional() }), req.body);
  q.run('INSERT INTO delivery_closed_dates (date, reason) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET reason = excluded.reason', b.date, b.reason);
  res.status(201).json({ ok: true });
});

router.delete('/delivery/closed-dates/:date', requireSuper, (req, res) => {
  q.run('DELETE FROM delivery_closed_dates WHERE date = ?', req.params.date);
  res.json({ ok: true });
});

/** Deliveries board: active orders grouped for a given day. */
router.get('/delivery/board', (req, res) => {
  const date = req.query.date;
  const branchId = adminBranch(req);
  const params = [];
  let where = "o.status IN ('PENDING','CONFIRMED','PREPARING','OUT_FOR_DELIVERY')";
  if (date) { where += ' AND o.delivery_date = ?'; params.push(date); }
  if (branchId) { where += ' AND o.branch_id = ?'; params.push(branchId); }
  const rows = q.all(
    `SELECT o.*, b.name AS branch_name FROM orders o LEFT JOIN branches b ON b.id = o.branch_id
      WHERE ${where} ORDER BY o.delivery_type = 'IMMEDIATE' DESC, o.delivery_date, o.slot_label, o.created_at`,
    ...params
  );
  res.json({ orders: rows.map((r) => fmt.order(r)) });
});

module.exports = router;
