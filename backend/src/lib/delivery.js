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

/** Is immediate (ASAP) delivery possible right now? */
function immediateAvailability(settings = getSettings(), now = new Date()) {
  if (settings.immediate_enabled !== 'true') {
    return { available: false, reason: 'Immediate delivery is currently paused' };
  }
  const today = istDate(now);
  const closed = q.get('SELECT reason FROM delivery_closed_dates WHERE date = ?', today);
  if (closed) return { available: false, reason: closed.reason || 'Store closed today' };
  const mins = istMinutes(now);
  const open = hhmmToMinutes(settings.store_open_time || '07:00');
  const close = hhmmToMinutes(settings.store_close_time || '22:00');
  const eta = Number(settings.immediate_eta_minutes || 45);
  if (mins < open) return { available: false, reason: `Opens at ${settings.store_open_time}` };
  if (mins + eta > close) return { available: false, reason: 'Store is closing for today' };
  return { available: true, etaMinutes: eta };
}

/** Upcoming dates with their slots and remaining capacity. */
function regularSchedule(settings = getSettings(), now = new Date()) {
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
      GROUP BY delivery_date, slot_id`,
    today, lastDate, ...ACTIVE_ORDER_STATUSES
  );
  const bookedMap = new Map(booked.map((b) => [`${b.delivery_date}|${b.slot_id}`, b.n]));

  const days = [];
  for (let i = 0; i < daysAhead; i++) {
    const date = addDays(today, i);
    const isClosed = closed.has(date);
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
      closedReason: closed.get(date) || null,
      slots: daySlots,
      available: daySlots.some((s) => s.available),
    });
  }
  return days;
}

function isSlotAvailable(date, slotId, settings = getSettings(), now = new Date()) {
  const day = regularSchedule(settings, now).find((d) => d.date === date);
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
