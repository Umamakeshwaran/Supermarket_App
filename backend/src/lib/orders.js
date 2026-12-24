const crypto = require('crypto');
const { q, tx, getSettings } = require('../db');
const { HttpError } = require('./http');
const fmt = require('./format');
const { istDate } = require('./time');
const { money, deliveryCharge, immediateAvailability, isSlotAvailable } = require('./delivery');
const { notifyAdmins, emitAdmins, emitUser, emitStaff, pushToUser, pushToStaff, stockChanged } = require('./notify');
const { getBranch, servesPincode, mapsLink } = require('./branches');
const tracking = require('./tracking');

// Product columns plus the branch's own price, MRP, stock and low-stock level.
const BRANCH_PRODUCT_COLS = `p.id, p.name, p.description, p.category_id, p.unit, p.max_per_order, p.image_url, p.emoji,
  p.is_featured, p.is_active, p.created_at, p.updated_at,
  bp.branch_id, bp.price, bp.mrp, bp.stock, bp.low_stock_threshold, bp.is_available`;

const STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];
const STATUS_LABEL = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
// Allowed forward transitions. Admin may cancel anything not yet delivered.
const TRANSITIONS = {
  PENDING: ['CONFIRMED', 'PREPARING', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};
const CUSTOMER_CANCELLABLE = ['PENDING', 'CONFIRMED'];

/** e.g. MP-261219-7K3QX : date (IST) + random, unique-checked. */
function newOrderNo() {
  const d = istDate().replace(/-/g, '').slice(2);
  for (let i = 0; i < 10; i++) {
    const rand = crypto.randomBytes(4).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 5);
    const no = `MP-${d}-${rand.padEnd(5, 'X')}`;
    if (!q.get('SELECT 1 FROM orders WHERE order_no = ?', no)) return no;
  }
  return `MP-${d}-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Price a cart against the branch's live stock and prices.
 * items: [{ productId, quantity }]
 */
function quote(items, deliveryType, settings = getSettings(), branchId) {
  const branch = getBranch(branchId);
  if (!branch) throw new HttpError(400, 'Choose a branch first');
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Your cart is empty');
  const merged = new Map();
  for (const it of items) {
    const id = Number(it.productId);
    const qty = Math.floor(Number(it.quantity));
    if (!id || !qty || qty < 1) throw new HttpError(400, 'Invalid cart item');
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  const lines = [];
  const problems = [];
  // One query for the whole cart (was one query per item).
  const ids = [...merged.keys()];
  const byId = new Map(
    q.all(
      `SELECT ${BRANCH_PRODUCT_COLS} FROM products p
         JOIN branch_products bp ON bp.product_id = p.id AND bp.branch_id = ?
        WHERE p.id IN (${ids.map(() => '?').join(',')})`,
      branch.id, ...ids
    ).map((p) => [p.id, p])
  );
  for (const [id, qty] of merged) {
    const p = byId.get(id);
    if (!p || !p.is_active || !p.is_available) {
      problems.push({ productId: id, message: `This product is not sold at ${branch.name}`, unavailable: true });
      continue;
    }
    if (p.stock <= 0) {
      problems.push({ productId: id, message: `${p.name} is out of stock at ${branch.name}`, available: 0 });
      continue;
    }
    if (qty > p.stock) problems.push({ productId: id, message: `Only ${p.stock} of ${p.name} left at ${branch.name}`, available: p.stock });
    if (qty > p.max_per_order) problems.push({ productId: id, message: `Max ${p.max_per_order} of ${p.name} per order`, available: p.max_per_order });
    lines.push({
      product: p,
      quantity: qty,
      lineTotal: money(p.price * qty),
      savings: p.mrp && p.mrp > p.price ? money((p.mrp - p.price) * qty) : 0,
    });
  }
  const subtotal = money(lines.reduce((s, l) => s + l.lineTotal, 0));
  const savings = money(lines.reduce((s, l) => s + l.savings, 0));
  const type = deliveryType === 'IMMEDIATE' ? 'IMMEDIATE' : 'REGULAR';
  const charge = deliveryCharge(subtotal, type, settings);
  return {
    branch,
    lines,
    problems,
    itemCount: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal,
    savings,
    deliveryCharge: charge,
    total: money(subtotal + charge),
    minOrderAmount: Number(settings.min_order_amount || 0),
  };
}

function quoteResponse(qt) {
  return {
    branchId: qt.branch.id,
    branchName: qt.branch.name,
    items: qt.lines.map((l) => ({
      productId: l.product.id,
      name: l.product.name,
      unit: l.product.unit,
      price: l.product.price,
      mrp: l.product.mrp,
      quantity: l.quantity,
      lineTotal: l.lineTotal,
      stock: l.product.stock,
      imageUrl: l.product.image_url,
      emoji: l.product.emoji,
    })),
    problems: qt.problems,
    itemCount: qt.itemCount,
    subtotal: qt.subtotal,
    savings: qt.savings,
    deliveryCharge: qt.deliveryCharge,
    total: qt.total,
    minOrderAmount: qt.minOrderAmount,
  };
}

function loadOrder(id) {
  const o = q.get('SELECT o.*, b.name AS branch_name FROM orders o LEFT JOIN branches b ON b.id = o.branch_id WHERE o.id = ?', id);
  if (!o) return null;
  const items = q.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', id);
  const history = q.all('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id', id);
  const order = fmt.order(o, items, history);
  const b = getBranch(o.branch_id);
  order.branch = b
    ? { id: b.id, code: b.code, name: b.name, address: b.address, area: b.area, city: b.city, state: b.state, pincode: b.pincode, phone: b.phone, mapsUrl: mapsLink(b) }
    : null;
  return order;
}

function adjustStock(branchId, productId, change, reason, reference) {
  return adjustStockMany(branchId, [{ productId, change }], reason, reference).get(productId);
}

/**
 * Apply several stock changes at one branch with one UPDATE and one INSERT.
 * changes: [{ productId, change }]. Returns Map(productId -> { id, name, stock, low_stock_threshold, branch_id }).
 */
function adjustStockMany(branchId, changes, reason, reference) {
  const list = changes.filter((c) => c.productId && c.change);
  if (!list.length || !branchId) return new Map();
  const values = list.map(() => '(?, ?)').join(', ');
  const rows = q.all(
    `WITH ch(id, delta) AS (VALUES ${values})
     UPDATE branch_products SET stock = stock + ch.delta, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       FROM ch WHERE branch_products.branch_id = ? AND branch_products.product_id = ch.id
     RETURNING branch_products.product_id AS id, branch_products.stock AS stock,
               branch_products.low_stock_threshold AS low_stock_threshold, branch_products.branch_id AS branch_id`,
    ...list.flatMap((c) => [c.productId, c.change]), branchId
  );
  if (rows.length) {
    const names = new Map(q.all(`SELECT id, name FROM products WHERE id IN (${rows.map(() => '?').join(',')})`, ...rows.map((r) => r.id)).map((r) => [r.id, r.name]));
    for (const r of rows) r.name = names.get(r.id);
  }
  const after = new Map(rows.map((r) => [r.id, r]));
  const moved = list.filter((c) => after.has(c.productId));
  if (moved.length) {
    q.run(
      `INSERT INTO stock_movements (branch_id, product_id, change, reason, reference, stock_after) VALUES ${moved.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
      ...moved.flatMap((c) => [branchId, c.productId, c.change, reason, reference, after.get(c.productId).stock])
    );
  }
  return after;
}

/** Raise a low/out-of-stock alert (with the branch name) when a branch's stock crosses its threshold downward. */
function stockAlert(before, after) {
  const b = getBranch(after.branch_id);
  const where = b ? ` · ${b.name}` : '';
  if (after.stock <= 0 && before > 0) {
    notifyAdmins({ type: 'OUT_OF_STOCK', title: `Out of stock: ${after.name}${where}`, body: 'Restock to keep selling this item.', productId: after.id, branchId: after.branch_id });
  } else if (after.stock <= after.low_stock_threshold && before > after.low_stock_threshold) {
    notifyAdmins({ type: 'LOW_STOCK', title: `Low stock: ${after.name}${where}`, body: `Only ${after.stock} left (alert at ${after.low_stock_threshold}).`, productId: after.id, branchId: after.branch_id });
  }
}

/** Create an order at a branch: validates the delivery area, stock and delivery choice and reserves stock atomically. */
function placeOrder(user, body, branch) {
  const settings = getSettings();
  if (!branch || !branch.is_active) throw new HttpError(409, 'This branch is not taking orders right now. Please choose another branch.');
  if (branch.status === 'TEMP_CLOSED') {
    throw new HttpError(409, `${branch.name} is temporarily closed${branch.status_note ? ` (${branch.status_note})` : ''}. Please choose another branch.`);
  }
  const deliveryType = body.deliveryType;
  let deliveryDate = null;
  let slot = null;
  let eta = null;

  if (deliveryType === 'IMMEDIATE') {
    const imm = immediateAvailability(settings, new Date(), branch);
    if (!imm.available) throw new HttpError(409, `Immediate delivery unavailable: ${imm.reason}`);
    deliveryDate = istDate();
    eta = imm.etaMinutes;
  } else {
    const check = isSlotAvailable(body.deliveryDate, body.slotId, settings, new Date(), branch);
    if (!check.ok) throw new HttpError(409, check.reason);
    deliveryDate = body.deliveryDate;
    slot = check.slot;
  }

  const address = body.address || {
    line1: user.address_line1, line2: user.address_line2, landmark: user.landmark,
    city: user.city, state: user.state, pincode: user.pincode,
  };
  if (!servesPincode(branch, address.pincode)) {
    throw new HttpError(409, `${branch.name} does not deliver to PIN code ${address.pincode}. Please choose another branch.`);
  }

  const stockAlerts = []; // raised after the transaction commits
  const orderId = tx(() => {
    const qt = quote(body.items, deliveryType, settings, branch.id);
    if (qt.problems.length) throw new HttpError(409, qt.problems[0].message, qt.problems);
    if (qt.subtotal < qt.minOrderAmount) throw new HttpError(400, `Minimum order amount is ₹${qt.minOrderAmount}`);
    if (body.expectedTotal !== undefined && Math.abs(Number(body.expectedTotal) - qt.total) > 0.009) {
      throw new HttpError(409, 'Prices changed since you opened checkout. Please review your order again.', { quote: quoteResponse(qt) });
    }

    const orderNo = newOrderNo();
    const info = q.run(
      `INSERT INTO orders (order_no, user_id, branch_id, status, delivery_type, delivery_date, slot_id, slot_label, eta_minutes,
         address_json, contact_name, contact_mobile, item_count, subtotal, savings, delivery_charge, total,
         payment_preference, notes, dest_lat, dest_lng)
       VALUES (?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      orderNo, user.id, branch.id, deliveryType, deliveryDate, slot && slot.id,
      slot ? `${slot.label} (${slot.startTime}–${slot.endTime})` : null, eta,
      JSON.stringify(address), user.name, user.mobile, qt.itemCount, qt.subtotal, qt.savings,
      qt.deliveryCharge, qt.total, body.paymentPreference, body.notes,
      body.address ? null : user.pin_lat, body.address ? null : user.pin_lng
    );
    const id = Number(info.lastInsertRowid);
    // All items in one INSERT and all stock changes in one UPDATE (was 4 queries per item).
    q.run(
      `INSERT INTO order_items (order_id, product_id, name, unit, image_url, emoji, price, mrp, quantity, line_total)
       VALUES ${qt.lines.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      ...qt.lines.flatMap((l) => [
        id, l.product.id, l.product.name, l.product.unit, l.product.image_url, l.product.emoji,
        l.product.price, l.product.mrp, l.quantity, l.lineTotal,
      ])
    );
    const after = adjustStockMany(branch.id, qt.lines.map((l) => ({ productId: l.product.id, change: -l.quantity })), 'ORDER', orderNo);
    for (const l of qt.lines) stockAlerts.push([l.product.stock, after.get(l.product.id)]);
    q.run(
      'INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)',
      id, 'PENDING', 'Order placed', 'customer'
    );
    return id;
  });

  for (const [before, after] of stockAlerts) if (after) stockAlert(before, after);
  // The last one was sold: other customers' open apps should stop offering it.
  if (stockAlerts.some(([, after]) => after && after.stock <= 0)) stockChanged(branch.id);

  const order = loadOrder(orderId);
  const when = order.deliveryType === 'IMMEDIATE'
    ? `Immediate (~${order.etaMinutes} min)`
    : `${order.deliveryDate} ${order.slotLabel}`;
  notifyAdmins({
    type: 'NEW_ORDER',
    title: `New order ${order.orderNo} · ₹${order.total.toFixed(2)} · ${branch.name}`,
    body: `${branch.name} · ${order.contactName} (${order.contactMobile}) · ${order.itemCount} items · ${when} · ${order.paymentPreference} on delivery`,
    orderId,
    branchId: branch.id,
    payload: { order },
  });
  emitAdmins('order:new', { order }, branch.id);
  return order;
}

/** Change order status (admin or customer-cancel). Restores stock on cancellation. */
function changeStatus(orderId, nextStatus, { actor, note, isCustomer = false } = {}) {
  const current = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  if (!current) throw new HttpError(404, 'Order not found');
  if (!STATUSES.includes(nextStatus)) throw new HttpError(400, 'Unknown status');
  if (current.status === nextStatus) return loadOrder(orderId);
  if (isCustomer) {
    if (nextStatus !== 'CANCELLED' || !CUSTOMER_CANCELLABLE.includes(current.status)) {
      throw new HttpError(409, 'This order can no longer be cancelled. Please call the store.');
    }
  } else if (!TRANSITIONS[current.status].includes(nextStatus)) {
    throw new HttpError(409, `Cannot move order from ${STATUS_LABEL[current.status]} to ${STATUS_LABEL[nextStatus]}`);
  }

  let backInStock = false;
  tx(() => {
    q.run(
      `UPDATE orders SET status = ?, cancel_reason = CASE WHEN ? = 'CANCELLED' THEN ? ELSE cancel_reason END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      nextStatus, nextStatus, note, orderId
    );
    q.run('INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)', orderId, nextStatus, note, actor);
    if (nextStatus === 'CANCELLED') {
      const items = q.all('SELECT product_id, quantity FROM order_items WHERE order_id = ?', orderId);
      const after = adjustStockMany(current.branch_id, items.map((it) => ({ productId: it.product_id, change: it.quantity })), 'CANCEL', current.order_no);
      backInStock = items.some((it) => after.get(it.product_id)?.stock === it.quantity);
    }
  });

  if (backInStock) stockChanged(current.branch_id);
  // Delivered or cancelled: stop following the partner (unless they carry other orders).
  if (current.partner_id) tracking.clearIfIdle(current.partner_id);

  const order = loadOrder(orderId);
  if (isCustomer) {
    notifyAdmins({
      type: 'ORDER_CANCELLED',
      title: `Order ${order.orderNo} cancelled by customer${order.branchName ? ` · ${order.branchName}` : ''}`,
      body: note || 'No reason given',
      orderId,
      branchId: current.branch_id,
    });
  } else {
    const messages = {
      CONFIRMED: 'Your order has been confirmed.',
      PREPARING: 'We are packing your items.',
      OUT_FOR_DELIVERY: `${order.partnerName ? `${order.partnerName} is on the way with your order.` : 'Your order is on the way.'} Tap to track it.${order.paymentStatus === 'PAID' ? '' : ` Please keep ₹${order.total.toFixed(2)} ready (${order.paymentPreference}).`}`,
      DELIVERED: 'Delivered! Thank you for shopping with us.',
      CANCELLED: `Your order was cancelled${note ? `: ${note}` : ''}.`,
    };
    pushToUser(order.userId, `Order ${order.orderNo}: ${STATUS_LABEL[nextStatus]}`, messages[nextStatus] || '', { orderId, ...(nextStatus === 'OUT_FOR_DELIVERY' ? { type: 'TRACK' } : {}) });
  }
  emitAdmins('order:updated', { order }, current.branch_id);
  emitUser(order.userId, 'order:updated', { order });
  return order;
}

/** Record how the customer paid at the door, or put the payment back to pending. */
function recordPayment(orderId, { paymentStatus, paymentMethod, reference }, actor) {
  const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  if (o.status === 'CANCELLED') throw new HttpError(409, 'Cancelled orders cannot be marked paid');
  const paid = paymentStatus === 'PAID';
  if (paid && !paymentMethod) throw new HttpError(400, 'Select how the customer paid (Cash or UPI)');
  q.run(
    `UPDATE orders SET payment_status = ?, payment_method = ?, payment_reference = ?,
       paid_at = CASE WHEN ? = 'PAID' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    paymentStatus, paid ? paymentMethod : null, paid ? reference || null : null, paymentStatus, orderId
  );
  q.run('INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)', orderId, o.status,
    paid ? `Payment received via ${paymentMethod}${reference ? ` (ref ${reference})` : ''}` : 'Payment marked pending', actor);
  const order = loadOrder(orderId);
  emitAdmins('order:updated', { order }, o.branch_id);
  emitUser(o.user_id, 'order:updated', { order });
  return order;
}

/** Give an order to a delivery partner of its branch, or take it back (partnerId null). */
function assignPartner(orderId, partnerId, actor) {
  const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  if (['DELIVERED', 'CANCELLED'].includes(o.status)) throw new HttpError(409, 'This order is already closed');
  if ((o.partner_id ?? null) === (partnerId ?? null)) return loadOrder(orderId);
  const p = partnerId ? q.get("SELECT id, name, branch_id FROM admins WHERE id = ? AND role = 'DELIVERY_PARTNER'", partnerId) : null;
  if (partnerId && !p) throw new HttpError(400, 'Choose a delivery partner');
  if (p && p.branch_id !== o.branch_id) throw new HttpError(400, `${p.name} works for another branch`);
  q.run(
    `UPDATE orders SET partner_id = ?, partner_name = ?, nearby_notified_at = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    p ? p.id : null, p ? p.name : null, orderId
  );
  q.run('INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)', orderId, o.status,
    p ? `Delivery partner: ${p.name}` : 'Delivery partner removed', actor);
  if (o.partner_id) tracking.clearIfIdle(o.partner_id);
  const order = loadOrder(orderId);
  if (p) {
    emitStaff(p.id, 'deliveries:changed', { active: o.status === 'OUT_FOR_DELIVERY' });
    pushToStaff(p.id, `New delivery: ${order.orderNo}`,
      `${order.contactName} · ${[order.address.line1, order.address.city].filter(Boolean).join(', ')} · ${order.paymentStatus === 'PAID' ? 'paid' : `collect ₹${order.total.toFixed(2)}`}`,
      { type: 'DELIVERY', orderId });
  }
  emitAdmins('order:updated', { order }, o.branch_id);
  emitUser(o.user_id, 'order:updated', { order });
  return order;
}

module.exports = {
  recordPayment, assignPartner,
  STATUSES, STATUS_LABEL, TRANSITIONS, CUSTOMER_CANCELLABLE,
  quote, quoteResponse, placeOrder, changeStatus, loadOrder, adjustStock, adjustStockMany, stockAlert, BRANCH_PRODUCT_COLS,
};
