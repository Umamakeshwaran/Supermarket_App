// All business dates/times are Indian Standard Time (UTC+05:30, no DST).
const IST_OFFSET_MIN = 330;

function nowIST(date = new Date()) {
  return new Date(date.getTime() + IST_OFFSET_MIN * 60000);
}

/** YYYY-MM-DD of the given instant in IST */
function istDate(date = new Date()) {
  return nowIST(date).toISOString().slice(0, 10);
}

/** Minutes since IST midnight for the given instant */
function istMinutes(date = new Date()) {
  const d = nowIST(date);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function hhmmToMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** SQL expression converting a UTC ISO column to an IST date string (use for GROUP BY, not WHERE). */
const sqlIstDate = (col) => `date(${col}, '+330 minutes')`;

/** UTC ISO timestamp of IST midnight at the start of the given YYYY-MM-DD. */
function istDayStartUtc(ymd) {
  return new Date(`${ymd}T00:00:00.000+05:30`).toISOString();
}

/**
 * [startUtc, endUtc) covering IST dates from..to inclusive. Filtering with
 * `created_at >= ? AND created_at < ?` can use an index on created_at;
 * wrapping the column in date(...) cannot.
 */
function istRangeUtc(from, to) {
  return [istDayStartUtc(from), istDayStartUtc(addDays(to, 1))];
}

module.exports = { nowIST, istDate, istMinutes, hhmmToMinutes, addDays, sqlIstDate, istDayStartUtc, istRangeUtc };
