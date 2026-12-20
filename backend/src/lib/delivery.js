const { q, getSettings } = require('../db');
const { istDate, istMinutes, hhmmToMinutes, addDays } = require('./time');

const ACTIVE_ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY'];

function money(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Delivery charge for a given subtotal and delivery type, using store settings. */
function deliveryCharge(subtotal, type, settings = getSettings()) {
  const freeAbove = Number(settings.free_delivery_above || 0);
  if (type === 'IMMEDIATE') return money(settings.immediate_charge || 0);
  if (freeAbove > 0 && subtotal >= freeAbove) return 0;
  return money(settings.regular_charge || 0);
}

/**
 * Is immediate (ASAP) delivery possible right now? With a branch, its own hours, switch and ETA apply;
 * the store-wide switch in Settings can still pause immediate delivery for every branch.
 */
function immediateAvailability(settings = getSettings(), now = new Date(), branch = null) {
  if (settings.immediate_enabled !== 'true') {
    return { available: false, reason: 'Immediate delivery is currently paused' };
  }
  if (branch && branch.status === 'TEMP_CLOSED') {
    return { available: false, reason: `${branch.name} is temporarily closed${branch.status_note ? `: ${branch.status_note}` : ''}` };
  }
  if (branch && !branch.immediate_enabled) {
    return { available: false, reason: `${branch.name} does not offer immediate delivery right now` };
  }
  const today = istDate(now);
  const closed = q.get('SELECT reason FROM delivery_closed_dates WHERE date = ?', today);
  if (closed) return { available: false, reason: closed.reason || 'Store closed today' };
  const mins = istMinutes(now);
  const openTime = branch ? branch.open_time : settings.store_open_time || '07:00';
  const closeTime = branch ? branch.close_time : settings.store_close_time || '22:00';
  const eta = Number(branch ? branch.immediate_eta_minutes : settings.immediate_eta_minutes || 45);
  if (mins < hhmmToMinutes(openTime)) return { available: false, reason: `Opens at ${openTime}` };
  if (mins + eta > hhmmToMinutes(closeTime)) return { available: false, reason: `${branch ? branch.name : 'Store'} is closing for today` };
  return { available: true, etaMinutes: eta };
}

/** Upcoming dates with their slots and remaining capacity (slot capacity is per branch). */
function regularSchedule(settings = getSettings(), now = new Date(), branch = null) {
  const daysAhead = Math.max(1, Number(settings.booking_days_ahead || 7));
  const cutoff = Number(settings.slot_cutoff_minutes || 60);
  const slots = q.all('SELECT * FROM delivery_slots WHERE is_active = 1 ORDER BY start_time');
  const today = istDate(now);
  const nowMins = istMinutes(now);
  const lastDate = addDays(today, daysAhead - 1);
  const closed = new Map(
    q.all('SELECT date, reason FROM delivery_closed_dates WHERE date BETWEEN ? AND ?', today, lastDate)
      .map((r) => [r.date, r.reason])
  );
  const booked = q.all(
    `SELECT delivery_date, slot_id, COUNT(*) AS n FROM orders
      WHERE delivery_type = 'REGULAR' AND delivery_date BETWEEN ? AND ?
        AND status IN (${ACTIVE_ORDER_STATUSES.map(() => '?').join(',')})
        ${branch ? 'AND branch_id = ?' : ''}
      GROUP BY delivery_date, slot_id`,
    today, lastDate, ...ACTIVE_ORDER_STATUSES, ...(branch ? [branch.id] : [])
  );
  const regularOff = branch && (!branch.regular_enabled || branch.status === 'TEMP_CLOSED');
  const bookedMap = new Map(booked.map((b) => [`${b.delivery_date}|${b.slot_id}`, b.n]));

  const days = [];
  for (let i = 0; i < daysAhead; i++) {
    const date = addDays(today, i);
    const isClosed = closed.has(date) || regularOff;
    const daySlots = slots.map((s) => {
      const used = bookedMap.get(`${date}|${s.id}`) || 0;
      const remaining = Math.max(0, s.capacity - used);
      const tooLate = i === 0 && hhmmToMinutes(s.start_time) - cutoff < nowMins;
      return {
        id: s.id,
        label: s.label,
        startTime: s.start_time,
        endTime: s.end_time,
        remaining,
        available: !isClosed && !tooLate && remaining > 0,
      };
    });
    days.push({
      date,
      closed: isClosed,
      closedReason: regularOff ? (branch.status === 'TEMP_CLOSED' ? `${branch.name} is temporarily closed` : `${branch.name} is not taking scheduled orders`) : closed.get(date) || null,
      slots: daySlots,
      available: daySlots.some((s) => s.available),
    });
  }
  return days;
}

function isSlotAvailable(date, slotId, settings = getSettings(), now = new Date(), branch = null) {
  const day = regularSchedule(settings, now, branch).find((d) => d.date === date);
  if (!day) return { ok: false, reason: 'Selected date is not open for booking' };
  const slot = day.slots.find((s) => s.id === Number(slotId));
  if (!slot) return { ok: false, reason: 'Selected time slot does not exist' };
  if (!slot.available) return { ok: false, reason: 'Selected time slot is no longer available' };
  return { ok: true, slot };
}

module.exports = {
  ACTIVE_ORDER_STATUSES,
  money,
  deliveryCharge,
  immediateAvailability,
  regularSchedule,
  isSlotAvailable,
};
