// Live delivery tracking: where the delivery partner is, how far that is from the customer, and about when they arrive.
// Only the latest position of a partner is kept, only while they have an order out for delivery.
const { q } = require('../db');
const { getBranch, distanceKm } = require('./branches');
const { emitAdmins, emitUser, emitStaff, pushToUser } = require('./notify');

const LIVE_SECONDS = 120; // older than this: show "last updated" instead of an arrival time
const NEARBY_KM = 0.5;
const ROAD_FACTOR = 1.3; // roads are longer than the straight line
const SPEED_KMH = 20; // two-wheeler in town
const DOOR_MINUTES = 2; // parking and finding the door

const COLS = `o.id, o.order_no, o.user_id, o.branch_id, o.status, o.partner_id, o.partner_name, o.dest_lat, o.dest_lng,
  o.nearby_notified_at, o.contact_name, o.contact_mobile, o.address_json, o.total, o.payment_preference, o.payment_status,
  o.payment_method, o.updated_at,
  a.phone AS partner_phone, a.lat AS partner_lat, a.lng AS partner_lng, a.located_at AS partner_at,
  (SELECT COUNT(*) FROM orders x WHERE x.partner_id = o.partner_id AND x.status = 'OUT_FOR_DELIVERY' AND x.id != o.id) AS other_stops`;
const FROM = 'FROM orders o LEFT JOIN admins a ON a.id = o.partner_id';

const hasPoint = (lat, lng) => lat !== null && lat !== undefined && lng !== null && lng !== undefined;

/** What the customer's map and the dashboard show for one order. The partner's position is left out unless it is out for delivery. */
function trackingOut(r, now = Date.now()) {
  const active = r.status === 'OUT_FOR_DELIVERY';
  const located = active && hasPoint(r.partner_lat, r.partner_lng);
  const ageSeconds = located ? Math.max(0, Math.round((now - Date.parse(r.partner_at)) / 1000)) : null;
  const live = located && ageSeconds <= LIVE_SECONDS;
  const straight = live && hasPoint(r.dest_lat, r.dest_lng) ? distanceKm(r.partner_lat, r.partner_lng, r.dest_lat, r.dest_lng, 3) : null;
  const road = straight === null ? null : straight * ROAD_FACTOR;
  const b = getBranch(r.branch_id);
  return {
    orderId: r.id,
    orderNo: r.order_no,
    status: r.status,
    active,
    partner: r.partner_name ? { name: r.partner_name, phone: active ? r.partner_phone || null : null } : null,
    location: located ? { lat: r.partner_lat, lng: r.partner_lng } : null,
    lastUpdateAt: located ? r.partner_at : null,
    ageSeconds,
    live,
    destination: hasPoint(r.dest_lat, r.dest_lng) ? { lat: r.dest_lat, lng: r.dest_lng } : null,
    distanceKm: road === null ? null : Math.round(road * 10) / 10,
    etaMinutes: road === null ? null : Math.max(1, Math.ceil((road / SPEED_KMH) * 60) + (straight > 0.1 ? DOOR_MINUTES : 0)),
    nearby: straight !== null && straight <= NEARBY_KM,
    otherStops: active ? r.other_stops || 0 : 0,
    branch: b ? { id: b.id, name: b.name, lat: b.lat, lng: b.lng } : null,
  };
}

const trackingRow = (orderId) => q.get(`SELECT ${COLS} ${FROM} WHERE o.id = ?`, orderId);
const loadTracking = (orderId) => {
  const r = trackingRow(orderId);
  return r ? trackingOut(r) : null;
};

/** Every order out for delivery (at one branch, or all), for the dashboard's map. */
function liveDeliveries(branchId) {
  return q.all(
    `SELECT ${COLS} ${FROM} WHERE o.status = 'OUT_FOR_DELIVERY' ${branchId ? 'AND o.branch_id = ?' : ''} ORDER BY o.updated_at`,
    ...(branchId ? [branchId] : [])
  ).map((r) => ({
    ...trackingOut(r),
    partnerId: r.partner_id,
    contactName: r.contact_name,
    contactMobile: r.contact_mobile,
    address: JSON.parse(r.address_json),
    total: r.total,
    paymentPreference: r.payment_preference,
    paymentStatus: r.payment_status,
    paymentMethod: r.payment_method,
  }));
}

function broadcast(r) {
  const tracking = trackingOut(r);
  emitUser(r.user_id, 'delivery:location', { tracking });
  emitAdmins('delivery:location', { tracking }, r.branch_id);
  return tracking;
}

/** Tell the customer once per delivery that the partner is close. Returns false when they were told already. */
function notifyNearby(r) {
  const done = q.run(
    "UPDATE orders SET nearby_notified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND nearby_notified_at IS NULL AND status = 'OUT_FOR_DELIVERY'",
    r.id
  );
  if (!done.changes) return false;
  const due = r.payment_status === 'PAID' ? '' : ` Please keep ₹${r.total.toFixed(2)} ready (${r.payment_preference === 'UPI' ? 'UPI' : 'cash'}).`;
  pushToUser(r.user_id, `${r.partner_name || 'Your delivery partner'} is nearby`, `Order ${r.order_no} is almost at your door.${due}`, { type: 'TRACK', orderId: r.id });
  emitUser(r.user_id, 'delivery:nearby', { orderId: r.id });
  return true;
}

/** Save where a partner is and tell everyone following their deliveries. Returns how many are out: 0 means stop sharing. */
function updateLocation(partnerId, { lat, lng }) {
  const rows = () => q.all(`SELECT ${COLS} ${FROM} WHERE o.partner_id = ? AND o.status = 'OUT_FOR_DELIVERY'`, partnerId);
  if (!rows().length) {
    clearIfIdle(partnerId);
    return 0;
  }
  q.run('UPDATE admins SET lat = ?, lng = ?, located_at = ? WHERE id = ?', lat, lng, new Date().toISOString(), partnerId);
  const list = rows();
  for (const r of list) if (broadcast(r).nearby) notifyNearby(r);
  return list.length;
}

/** Forget a partner's position as soon as nothing they carry is out for delivery, and tell their phone. */
function clearIfIdle(partnerId) {
  if (!partnerId) return;
  const busy = q.get("SELECT 1 FROM orders WHERE partner_id = ? AND status = 'OUT_FOR_DELIVERY' LIMIT 1", partnerId);
  if (!busy) q.run('UPDATE admins SET lat = NULL, lng = NULL, located_at = NULL WHERE id = ?', partnerId);
  emitStaff(partnerId, 'deliveries:changed', { active: !!busy });
}

module.exports = { trackingRow, trackingOut, loadTracking, liveDeliveries, broadcast, notifyNearby, updateLocation, clearIfIdle };
