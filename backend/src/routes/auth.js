const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { q, getSettings } = require('../db');
const { sign, requireCustomer } = require('../middleware/auth');
const { parse, z, HttpError } = require('../lib/http');
const fmt = require('../lib/format');
const { activeBranches, getBranch, recommend, servesPincode } = require('../lib/branches');

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

const mobile = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number');
const password = z.string().min(6, 'Password must be at least 6 characters').max(72);
const address = z.object({
  line1: z.string().trim().min(3, 'House / flat / street is required').max(200),
  line2: z.string().trim().max(200).optional().nullable(),
  landmark: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().min(2, 'State is required').max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
});
const dob = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

function checkPincode(pincode) {
  const list = (getSettings().serviceable_pincodes || '').split(',').map((s) => s.trim()).filter(Boolean);
  if ((list.length && !list.includes(pincode)) || !activeBranches().some((b) => servesPincode(b, pincode))) {
    throw new HttpError(400, `Sorry, none of our branches deliver to PIN code ${pincode} yet`);
  }
}

// Optional location the app sends when the customer allows it.
// Location is kept only to about 100 m: enough to find the nearest branch, not a precise position.
const round3 = (v) => (v === null || v === undefined ? v : Math.round(v * 1000) / 1000);
const lat = z.coerce.number().min(-90).max(90).optional().nullable().transform(round3);
const lng = z.coerce.number().min(-180).max(180).optional().nullable().transform(round3);

/** Customer as the app sees it, with the name of their chosen branch. */
function userOut(u) {
  return fmt.user({ ...u, branch_name: getBranch(u.branch_id)?.name || null });
}

/** A branch id the customer may choose: it must exist, be open for orders and deliver to their PIN code. */
function checkBranch(branchId, pincode) {
  const b = getBranch(branchId);
  if (!b || !b.is_active) throw new HttpError(400, 'Please choose an available branch');
  if (pincode && !servesPincode(b, pincode)) throw new HttpError(400, `${b.name} does not deliver to PIN code ${pincode}`);
  return b;
}

router.post('/register', authLimiter, (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(2, 'Full name is required').max(80), mobile, password, address, dob,
      branchId: z.coerce.number().int().positive().optional().nullable(), lat, lng,
    }),
    req.body
  );
  checkPincode(body.address.pincode);
  // The branch the customer picked, or else the nearest one to their location / PIN code.
  const branchId = body.branchId
    ? checkBranch(body.branchId, body.address.pincode).id
    : recommend({ lat: body.lat, lng: body.lng, pincode: body.address.pincode }).recommendedId;
  if (q.get('SELECT id FROM users WHERE mobile = ?', body.mobile)) {
    throw new HttpError(409, 'This mobile number is already registered. Please log in.');
  }
  const hash = bcrypt.hashSync(body.password, 10);
  const a = body.address;
  const info = q.run(
    `INSERT INTO users (name, mobile, password_hash, address_line1, address_line2, landmark, city, state, pincode, dob, branch_id, lat, lng)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    body.name, body.mobile, hash, a.line1, a.line2, a.landmark, a.city, a.state, a.pincode, body.dob,
    branchId, body.lat ?? null, body.lng ?? null
  );
  const user = q.get('SELECT * FROM users WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ token: sign({ sub: user.id, role: 'customer' }), user: userOut(user) });
});

router.post('/login', authLimiter, (req, res) => {
  const body = parse(z.object({ mobile, password: z.string().min(1, 'Password is required') }), req.body);
  const user = q.get('SELECT * FROM users WHERE mobile = ?', body.mobile);
  if (!user || !bcrypt.compareSync(body.password, user.password_hash)) {
    throw new HttpError(401, 'Incorrect mobile number or password');
  }
  if (!user.is_active) throw new HttpError(403, 'This account has been disabled. Please contact the store.');
  res.json({ token: sign({ sub: user.id, role: 'customer' }), user: userOut(user) });
});

router.get('/me', requireCustomer, (req, res) => res.json({ user: userOut(req.user) }));

// Change the branch the customer shops from (and remember their latest location, if shared).
router.put('/me/branch', requireCustomer, (req, res) => {
  const body = parse(z.object({ branchId: z.coerce.number().int().positive(), lat, lng }), req.body);
  const b = checkBranch(body.branchId, req.user.pincode);
  q.run(
    `UPDATE users SET branch_id = ?, lat = COALESCE(?, lat), lng = COALESCE(?, lng),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    b.id, body.lat ?? null, body.lng ?? null, req.user.id
  );
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

router.put('/me', requireCustomer, (req, res) => {
  const body = parse(
    z.object({ name: z.string().trim().min(2).max(80).optional(), address: address.optional(), dob }),
    req.body
  );
  const u = req.user;
  const a = body.address || {
    line1: u.address_line1, line2: u.address_line2, landmark: u.landmark, city: u.city, state: u.state, pincode: u.pincode,
  };
  if (body.address) checkPincode(a.pincode);
  // The door marked on the map belongs to the old address.
  if (['line1', 'city', 'pincode'].some((k) => String(a[k] || '') !== String(u[k === 'line1' ? 'address_line1' : k] || ''))) {
    q.run('UPDATE users SET pin_lat = NULL, pin_lng = NULL WHERE id = ?', u.id);
  }
  q.run(
    `UPDATE users SET name = ?, address_line1 = ?, address_line2 = ?, landmark = ?, city = ?, state = ?, pincode = ?,
       dob = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    body.name ?? u.name, a.line1, a.line2, a.landmark, a.city, a.state, a.pincode,
    body.dob === undefined ? u.dob : body.dob, u.id
  );
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE id = ?', u.id)) });
});

router.put('/me/password', requireCustomer, (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
  if (!bcrypt.compareSync(body.currentPassword, req.user.password_hash)) {
    throw new HttpError(400, 'Current password is incorrect');
  }
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(body.newPassword, 10), req.user.id);
  res.json({ ok: true });
});

// Account deletion (required by Apple App Store & Google Play for apps with sign-up).
// Personal data is erased; past orders are kept, anonymised, for accounting records.
router.delete('/me', requireCustomer, (req, res) => {
  const body = parse(z.object({ password: z.string().min(1, 'Enter your password to confirm') }), req.body || {});
  if (!bcrypt.compareSync(body.password, req.user.password_hash)) throw new HttpError(400, 'Password is incorrect');
  const active = q.get(
    "SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN ('PENDING','CONFIRMED','PREPARING','OUT_FOR_DELIVERY')",
    req.user.id
  ).n;
  if (active > 0) throw new HttpError(409, 'You have orders in progress. Please wait until they are delivered or cancel them first.');
  const id = req.user.id;
  q.run(
    `UPDATE users SET name = 'Deleted user', mobile = ?, password_hash = ?, address_line1 = '-', address_line2 = NULL,
       landmark = NULL, city = '-', state = '-', pincode = '000000', dob = NULL, push_token = NULL, is_active = 0,
       lat = NULL, lng = NULL, pin_lat = NULL, pin_lng = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    `deleted-${id}-${Date.now()}`, bcrypt.hashSync(require('crypto').randomBytes(24).toString('hex'), 4), id
  );
  q.run(
    `UPDATE orders SET contact_name = 'Deleted user', contact_mobile = '-', notes = NULL, dest_lat = NULL, dest_lng = NULL,
       address_json = '{"line1":"-","city":"-","state":"-","pincode":"000000"}' WHERE user_id = ?`,
    id
  );
  res.json({ ok: true });
});

// The customer's door on the map, used for the distance and arrival time of deliveries (null removes it).
router.put('/me/pin', requireCustomer, (req, res) => {
  const b = parse(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(), req.body.pin);
  q.run('UPDATE users SET pin_lat = ?, pin_lng = ? WHERE id = ?', b ? b.lat : null, b ? b.lng : null, req.user.id);
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

// Offer notifications on or off. Order updates are always sent.
router.put('/me/offer-alerts', requireCustomer, (req, res) => {
  const body = parse(z.object({ enabled: z.boolean() }), req.body);
  q.run('UPDATE users SET offer_alerts = ? WHERE id = ?', body.enabled ? 1 : 0, req.user.id);
  res.json({ user: userOut(q.get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

router.put('/me/push-token', requireCustomer, (req, res) => {
  const body = parse(z.object({ token: z.string().max(300).nullable() }), req.body);
  if (body.token) {
    // A phone gets one person's alerts: drop this token from anyone who used the phone before.
    q.run('UPDATE users SET push_token = NULL WHERE push_token = ? AND id != ?', body.token, req.user.id);
    q.run('UPDATE admins SET push_token = NULL WHERE push_token = ?', body.token);
  }
  q.run('UPDATE users SET push_token = ? WHERE id = ?', body.token, req.user.id);
  res.json({ ok: true });
});

module.exports = router;
