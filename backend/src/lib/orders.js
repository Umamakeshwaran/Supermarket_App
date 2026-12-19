const crypto = require('crypto');
const { q, tx, getSettings } = require('../db');
const { HttpError } = require('./http');
const fmt = require('./format');
const { istDate } = require('./time');
const { money, deliveryCharge, immediateAvailability, isSlotAvailable } = require('./delivery');
const { notifyAdmins, emitAdmins, emitUser, pushToUser } = require('./notify');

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
 * Price a cart against live stock and prices.
 * items: [{ productId, quantity }]
 */
function quote(items, deliveryType, settings = getSettings()) {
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
    q.all(`SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((p) => [p.id, p])
  );
  for (const [id, qty] of merged) {
    const p = byId.get(id);
    if (!p || !p.is_active) {
      problems.push({ productId: id, message: 'This product is no longer available' });
      continue;
    }
    if (p.stock <= 0) {
      problems.push({ productId: id, message: `${p.name} is out of stock` });
      continue;
    }
    if (qty > p.stock) problems.push({ productId: id, message: `Only ${p.stock} of ${p.name} left`, available: p.stock });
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
  const o = q.get('SELECT * FROM orders WHERE id = ?', id);
  if (!o) return null;
  const items = q.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', id);
  const history = q.all('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id', id);
  return fmt.order(o, items, history);
}

function adjustStock(productId, change, reason, reference) {
  return adjustStockMany([{ productId, change }], reason, reference).get(productId);
}

/**
 * Apply several stock changes with one UPDATE and one INSERT (instead of 3 queries per product).
 * changes: [{ productId, change }]. Returns Map(productId -> { id, name, stock, low_stock_threshold }).
 */
function adjustStockMany(changes, reason, reference) {
  const list = changes.filter((c) => c.productId && c.change);
  if (!list.length) return new Map();
  const values = list.map(() => '(?, ?)').join(', ');
  const rows = q.all(
    `WITH ch(id, delta) AS (VALUES ${values})
     UPDATE products SET stock = stock + ch.delta, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       FROM ch WHERE products.id = ch.id
     RETURNING products.id AS id, products.name AS name, products.stock AS stock, products.low_stock_threshold AS low_stock_threshold`,
    ...list.flatMap((c) => [c.productId, c.change])
  );
  const after = new Map(rows.map((r) => [r.id, r]));
  const moved = list.filter((c) => after.has(c.productId));
  if (moved.length) {
    q.run(
      `INSERT INTO stock_movements (product_id, change, reason, reference, stock_after) VALUES ${moved.map(() => '(?, ?, ?, ?, ?)').join(', ')}`,
      ...moved.flatMap((c) => [c.productId, c.change, reason, reference, after.get(c.productId).stock])
    );
  }
  return after;
}

/** Raise a low/out-of-stock alert when a product crosses its threshold downward. */
function stockAlert(before, after) {
  if (after.stock <= 0 && before > 0) {
    notifyAdmins({ type: 'OUT_OF_STOCK', title: `Out of stock: ${after.name}`, body: 'Restock to keep selling this item.', productId: after.id });
  } else if (after.stock <= after.low_stock_threshold && before > after.low_stock_threshold) {
    notifyAdmins({ type: 'LOW_STOCK', title: `Low stock: ${after.name}`, body: `Only ${after.stock} left (alert at ${after.low_stock_threshold}).`, productId: after.id });
  }
}

/** Create an order: validates stock, delivery choice and reserves stock atomically. */
function placeOrder(user, body) {
  const settings = getSettings();
  const deliveryType = body.deliveryType;
  let deliveryDate = null;
  let slot = null;
  let eta = null;

  if (deliveryType === 'IMMEDIATE') {
    const imm = immediateAvailability(settings);
    if (!imm.available) throw new HttpError(409, `Immediate delivery unavailable: ${imm.reason}`);
    deliveryDate = istDate();
    eta = imm.etaMinutes;
  } else {
    const check = isSlotAvailable(body.deliveryDate, body.slotId, settings);
    if (!check.ok) throw new HttpError(409, check.reason);
    deliveryDate = body.deliveryDate;
    slot = check.slot;
  }

  const address = body.address || {
    line1: user.address_line1, line2: user.address_line2, landmark: user.landmark,
    city: user.city, state: user.state, pincode: user.pincode,
  };

  const stockAlerts = []; // raised after the transaction commits
  const orderId = tx(() => {
    const qt = quote(body.items, deliveryType, settings);
    if (qt.problems.length) throw new HttpError(409, qt.problems[0].message, qt.problems);
    if (qt.subtotal < qt.minOrderAmount) throw new HttpError(400, `Minimum order amount is ₹${qt.minOrderAmount}`);
    if (body.expectedTotal !== undefined && Math.abs(Number(body.expectedTotal) - qt.total) > 0.009) {
      throw new HttpError(409, 'Prices changed since you opened checkout. Please review your order again.', { quote: quoteResponse(qt) });
    }

    const orderNo = newOrderNo();
    const info = q.run(
      `INSERT INTO orders (order_no, user_id, status, delivery_type, delivery_date, slot_id, slot_label, eta_minutes,
         address_json, contact_name, contact_mobile, item_count, subtotal, savings, delivery_charge, total,
         payment_preference, notes)
       VALUES (?, ?, 'PENDING', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      orderNo, user.id, deliveryType, deliveryDate, slot && slot.id,
      slot ? `${slot.label} (${slot.startTime}–${slot.endTime})` : null, eta,
      JSON.stringify(address), user.name, user.mobile, qt.itemCount, qt.subtotal, qt.savings,
      qt.deliveryCharge, qt.total, body.paymentPreference, body.notes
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
    const after = adjustStockMany(qt.lines.map((l) => ({ productId: l.product.id, change: -l.quantity })), 'ORDER', orderNo);
    for (const l of qt.lines) stockAlerts.push([l.product.stock, after.get(l.product.id)]);
    q.run(
      'INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)',
      id, 'PENDING', 'Order placed', 'customer'
    );
    return id;
  });

  for (const [before, after] of stockAlerts) if (after) stockAlert(before, after);

  const order = loadOrder(orderId);
  const when = order.deliveryType === 'IMMEDIATE'
    ? `Immediate (~${order.etaMinutes} min)`
    : `${order.deliveryDate} ${order.slotLabel}`;
  notifyAdmins({
    type: 'NEW_ORDER',
    title: `New order ${order.orderNo} · ₹${order.total.toFixed(2)}`,
    body: `${order.contactName} (${order.contactMobile}) · ${order.itemCount} items · ${when} · ${order.paymentPreference} on delivery`,
    orderId,
    payload: { order },
  });
  emitAdmins('order:new', { order });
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

  tx(() => {
    q.run(
      `UPDATE orders SET status = ?, cancel_reason = CASE WHEN ? = 'CANCELLED' THEN ? ELSE cancel_reason END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      nextStatus, nextStatus, note, orderId
    );
    q.run('INSERT INTO order_status_history (order_id, status, note, actor) VALUES (?, ?, ?, ?)', orderId, nextStatus, note, actor);
    if (nextStatus === 'CANCELLED') {
      const items = q.all('SELECT product_id, quantity FROM order_items WHERE order_id = ?', orderId);
      adjustStockMany(items.map((it) => ({ productId: it.product_id, change: it.quantity })), 'CANCEL', current.order_no);
    }
  });

  const order = loadOrder(orderId);
  if (isCustomer) {
    notifyAdmins({
      type: 'ORDER_CANCELLED',
      title: `Order ${order.orderNo} cancelled by customer`,
      body: note || 'No reason given',
      orderId,
    });
  } else {
    const messages = {
      CONFIRMED: 'Your order has been confirmed.',
      PREPARING: 'We are packing your items.',
      OUT_FOR_DELIVERY: `Your order is on the way. Please keep ₹${order.total.toFixed(2)} ready (${order.paymentPreference}).`,
      DELIVERED: 'Delivered! Thank you for shopping with us.',
      CANCELLED: `Your order was cancelled${note ? `: ${note}` : ''}.`,
    };
    pushToUser(order.userId, `Order ${order.orderNo}: ${STATUS_LABEL[nextStatus]}`, messages[nextStatus] || '', { orderId });
  }
  emitAdmins('order:updated', { order });
  emitUser(order.userId, 'order:updated', { order });
  return order;
}

module.exports = {
  STATUSES, STATUS_LABEL, TRANSITIONS, CUSTOMER_CANCELLABLE,
  quote, quoteResponse, placeOrder, changeStatus, loadOrder, adjustStock, adjustStockMany, stockAlert,
};
