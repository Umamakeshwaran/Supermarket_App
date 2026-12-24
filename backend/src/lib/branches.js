// Branches: lookup (cached), nearest-branch suggestion, delivery-area check and which branch a request is for.
const { q } = require('../db');
const { cached } = require('./cache');
const { HttpError } = require('./http');
const { istMinutes, hhmmToMinutes } = require('./time');

/** All branches (active and inactive), cached until a branch is edited. */
function allBranches() {
  return cached('branches', ['branches'], () => q.all('SELECT * FROM branches ORDER BY sort_order, id'));
}

function getBranch(id) {
  return allBranches().find((b) => b.id === Number(id)) || null;
}

/** Branches customers can see: Active and Temporarily closed (Inactive ones are hidden). */
function activeBranches() {
  return allBranches().filter((b) => b.is_active);
}

/** Can customers place orders at this branch right now? (Active, not temporarily closed.) */
const isOrderable = (b) => !!b && !!b.is_active && b.status !== 'TEMP_CLOSED';

const STATUS_LABEL = { ACTIVE: 'Active', TEMP_CLOSED: 'Temporarily closed', INACTIVE: 'Inactive' };

/** Link that opens the branch in Google Maps: the saved link, else one built from its coordinates. */
function mapsLink(b) {
  if (b.maps_url) return b.maps_url;
  if (b.lat !== null && b.lat !== undefined && b.lng !== null && b.lng !== undefined) {
    return `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([b.name, b.address, b.city, b.pincode].filter(Boolean).join(', '))}`;
}

/**
 * Coordinates from a pasted Google Maps link, when the link contains them:
 * .../@13.0850,80.2101,17z  ·  ?q=13.085,80.21  ·  ?query=13.085,80.21  ·  !3d13.085!4d80.2101  ·  ll=13.08,80.21
 * Short links (maps.app.goo.gl/...) do not contain coordinates; the admin then enters them by hand.
 */
function coordsFromMapsUrl(url) {
  if (!url) return null;
  const s = decodeURIComponent(String(url));
  const pats = [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/, /[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/];
  for (const re of pats) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

const pincodeList = (b) => (b.delivery_pincodes || '').split(',').map((s) => s.trim()).filter(Boolean);

/** Straight-line distance in km between two points. */
function distanceKm(lat1, lng1, lat2, lng2, digits = 1) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined || Number.isNaN(Number(v)))) return null;
  const R = 6371;
  const rad = (d) => (Number(d) * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  const f = 10 ** digits;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * f) / f;
}

function isOpenNow(b, now = new Date()) {
  const m = istMinutes(now);
  return m >= hhmmToMinutes(b.open_time) && m < hhmmToMinutes(b.close_time);
}

/** Does this branch deliver to the PIN code? A branch with no PIN codes listed delivers anywhere. */
function servesPincode(b, pincode) {
  const list = pincodeList(b);
  return list.length === 0 || (!!pincode && list.includes(String(pincode).trim()));
}

/** Public shape of a branch, optionally with distance from the customer and whether it serves their PIN code. */
function branchOut(b, ctx = {}) {
  if (!b) return null;
  const distance = distanceKm(ctx.lat, ctx.lng, b.lat, b.lng);
  return {
    id: b.id,
    code: b.code,
    name: b.name,
    address: b.address,
    area: b.area,
    city: b.city,
    state: b.state,
    pincode: b.pincode,
    phone: b.phone,
    lat: b.lat,
    lng: b.lng,
    openTime: b.open_time,
    closeTime: b.close_time,
    isOpen: isOpenNow(b),
    deliveryPincodes: pincodeList(b),
    deliveryRadiusKm: b.delivery_radius_km,
    immediateEnabled: !!b.immediate_enabled,
    immediateEtaMinutes: b.immediate_eta_minutes,
    regularEnabled: !!b.regular_enabled,
    isActive: !!b.is_active,
    status: b.status || (b.is_active ? 'ACTIVE' : 'INACTIVE'),
    statusLabel: STATUS_LABEL[b.status] || (b.is_active ? 'Active' : 'Inactive'),
    statusNote: b.status_note || null,
    orderable: isOrderable(b),
    mapsUrl: mapsLink(b),
    sortOrder: b.sort_order,
    distanceKm: distance,
    withinRadius: distance === null ? null : distance <= b.delivery_radius_km,
    servesPincode: ctx.pincode ? servesPincode(b, ctx.pincode) : null,
  };
}

/**
 * The branch to suggest for a customer:
 * 1. a branch that lists their PIN code (nearest first if several),
 * 2. otherwise the nearest branch to their location,
 * 3. otherwise the first branch that delivers to their PIN code (or the first branch).
 */
function recommend({ lat, lng, pincode } = {}) {
  const all = activeBranches().map((b) => branchOut(b, { lat, lng, pincode }));
  if (!all.length) return { branches: [], recommendedId: null, reason: null };
  // Suggest only branches taking orders (temporarily closed ones are still listed, but not suggested).
  const list = all.some((b) => b.orderable) ? all.filter((b) => b.orderable) : all;
  const byDistance = (a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9);
  const listed = pincode ? list.filter((b) => b.deliveryPincodes.includes(String(pincode))).sort(byDistance) : [];
  let pick = listed[0];
  let reason = pick ? 'pincode' : null;
  if (!pick) {
    const located = list.filter((b) => b.distanceKm !== null && b.servesPincode !== false).sort(byDistance);
    if (located.length) {
      pick = located[0];
      reason = 'location';
    }
  }
  // No location: the branch with the closest PIN code to the delivery address (Indian PIN codes are
  // assigned by area, so 603202 is nearer 603xxx than 600xxx).
  if (!pick && /^\d{6}$/.test(String(pincode || ''))) {
    const gap = (b) => (/^\d{6}$/.test(String(b.pincode || '')) ? Math.abs(Number(b.pincode) - Number(pincode)) : 1e9);
    const near = list.filter((b) => b.servesPincode !== false).sort((x, y) => gap(x) - gap(y));
    if (near.length && gap(near[0]) < 1e9) {
      pick = near[0];
      reason = 'pincode';
    }
  }
  if (!pick) {
    pick = list.find((b) => b.servesPincode !== false) || list[0];
    reason = 'default';
  }
  const sorted = all.some((b) => b.distanceKm !== null) ? [...all].sort(byDistance) : all;
  return { branches: sorted, recommendedId: pick.id, reason };
}

/**
 * The branch a customer request is for: the X-Branch-Id header (or ?branch=), else the customer's saved branch,
 * else the first active branch, so older app versions without branches keep working.
 */
function requestBranch(req, { userBranchId } = {}) {
  const wanted = Number(req.get('x-branch-id') || req.query.branch || userBranchId || 0);
  const b = wanted ? getBranch(wanted) : null;
  if (b && b.is_active) return b;
  if (wanted && b && !b.is_active) throw new HttpError(409, `${b.name} is not taking orders right now. Please choose another branch.`);
  const first = activeBranches()[0];
  if (!first) throw new HttpError(503, 'No branch is open for orders');
  return first;
}

// ---------- Admin scope ----------
// Only this role sees every branch; any other role is limited, so a new role never gets more than it should.
const isSuper = (admin) => admin.role === 'SUPER_ADMIN';

/** Branch filter for an admin request: a manager is always limited to their branch; a super admin may pass ?branch=. */
function adminBranch(req) {
  if (!isSuper(req.admin)) return req.admin.branch_id;
  const id = Number(req.query.branch || 0);
  return id && getBranch(id) ? id : null;
}

/** Refuse when a manager reaches for a branch that is not theirs. */
function assertBranchAccess(req, branchId) {
  if (!isSuper(req.admin) && Number(branchId) !== Number(req.admin.branch_id)) {
    throw new HttpError(403, 'You can only manage your own branch');
  }
}

function requireSuper(req, res, next) {
  if (!isSuper(req.admin)) return res.status(403).json({ error: 'Only the Super Admin can do this' });
  next();
}

module.exports = {
  allBranches, activeBranches, getBranch, branchOut, isOrderable, mapsLink, coordsFromMapsUrl, STATUS_LABEL, recommend, requestBranch, distanceKm, isOpenNow,
  servesPincode, pincodeList, isSuper, adminBranch, assertBranchAccess, requireSuper,
};
