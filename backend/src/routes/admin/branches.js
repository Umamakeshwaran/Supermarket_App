// Branches and staff. The Super Admin creates branches and branch-manager logins; a manager can view
// their own branch and update its hours and delivery settings.
const express = require('express');
const bcrypt = require('bcryptjs');
const { q } = require('../../db');
const { parse, z, HttpError } = require('../../lib/http');
const { invalidate } = require('../../lib/cache');
const { dropStaff } = require('../../lib/notify');
const { allBranches, getBranch, branchOut, isSuper, assertBranchAccess, requireSuper, coordsFromMapsUrl } = require('../../lib/branches');

const router = express.Router();

const time = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM');
const pincodes = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
  .refine((l) => l.every((p) => /^\d{6}$/.test(p)), 'PIN codes must be 6 digits, separated by commas');
const branchSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,16}$/, 'Branch ID: 2-16 letters, numbers or dashes').optional().nullable().or(z.literal('')),
  name: z.string().trim().min(2, 'Branch name is required').max(80),
  address: z.string().trim().min(3, 'Address is required').max(250),
  area: z.string().trim().max(80).optional().nullable(),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().min(2).max(80).default('Tamil Nadu'),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'),
  phone: z.string().trim().max(20).optional().nullable(),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  openTime: time.default('07:00'),
  closeTime: time.default('22:00'),
  deliveryPincodes: pincodes.default([]),
  deliveryRadiusKm: z.coerce.number().min(0.5).max(100).default(10),
  immediateEnabled: z.boolean().default(true),
  immediateEtaMinutes: z.coerce.number().int().min(5).max(600).default(45),
  regularEnabled: z.boolean().default(true),
  isActive: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'TEMP_CLOSED', 'INACTIVE']).optional(),
  statusNote: z.string().trim().max(160).optional().nullable(),
  mapsUrl: z.string().trim().max(600).optional().nullable().or(z.literal(''))
    .refine((v) => !v || /^https?:\/\//i.test(v), 'Paste the full Google Maps link (starting with https://)'),
  sortOrder: z.coerce.number().int().default(0),
});
// What a branch manager may change about their own branch.
// A manager can also mark their branch Temporarily closed (and open it again), but not make it Inactive.
const MANAGER_FIELDS = ['phone', 'openTime', 'closeTime', 'immediateEnabled', 'immediateEtaMinutes', 'regularEnabled', 'status', 'statusNote'];

function branchWithCounts(b) {
  const c = q.get(
    `SELECT (SELECT COUNT(*) FROM branch_products WHERE branch_id = ? AND is_available = 1) AS products,
            (SELECT COUNT(*) FROM users WHERE branch_id = ?) AS customers,
            (SELECT COUNT(*) FROM admins WHERE branch_id = ? AND role = 'BRANCH_MANAGER') AS managers,
            (SELECT COUNT(*) FROM orders WHERE branch_id = ?) AS orders`,
    b.id, b.id, b.id, b.id
  );
  return { ...branchOut(b), savedMapsUrl: b.maps_url || '', counts: c };
}

function saveBranch(id, d) {
  // Status wins over the older isActive switch; isActive alone (older clients) maps to Active/Inactive.
  const status = d.status || (d.isActive === false ? 'INACTIVE' : 'ACTIVE');
  // Coordinates from a pasted Google Maps link when they were left empty.
  if ((d.lat === null || d.lat === undefined || d.lng === null || d.lng === undefined) && d.mapsUrl) {
    const c = coordsFromMapsUrl(d.mapsUrl);
    if (c) Object.assign(d, c);
  }
  const code = d.code ? String(d.code).toUpperCase() : null;
  if (code) {
    const taken = q.get('SELECT name FROM branches WHERE lower(code) = lower(?) AND id != ?', code, id || 0);
    if (taken) throw new HttpError(409, `Branch ID ${code} is already used by ${taken.name}`);
  }
  const cols = {
    code, status, status_note: status === 'ACTIVE' ? null : d.statusNote || null, maps_url: d.mapsUrl || null,
    name: d.name, address: d.address, area: d.area ?? null, city: d.city, state: d.state, pincode: d.pincode,
    phone: d.phone ?? null, lat: d.lat ?? null, lng: d.lng ?? null, open_time: d.openTime, close_time: d.closeTime,
    delivery_pincodes: d.deliveryPincodes.join(','), delivery_radius_km: d.deliveryRadiusKm,
    immediate_enabled: d.immediateEnabled ? 1 : 0, immediate_eta_minutes: d.immediateEtaMinutes,
    regular_enabled: d.regularEnabled ? 1 : 0, is_active: status === 'INACTIVE' ? 0 : 1, sort_order: d.sortOrder,
  };
  if (d.openTime >= d.closeTime) throw new HttpError(400, 'Closing time must be after opening time');
  const dupe = q.get('SELECT id FROM branches WHERE lower(name) = lower(?) AND id != ?', d.name, id || 0);
  if (dupe) throw new HttpError(409, 'Another branch already has this name');
  const keys = Object.keys(cols);
  if (id) {
    q.run(`UPDATE branches SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(cols), id);
    if (!code) q.run("UPDATE branches SET code = 'BR' || printf('%03d', id) WHERE id = ?", id);
    return id;
  }
  const newId = Number(q.run(`INSERT INTO branches (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(cols)).lastInsertRowid);
  // A new branch without an ID gets the next free BRnnn.
  if (!code) {
    let n = newId;
    while (q.get('SELECT 1 FROM branches WHERE lower(code) = lower(?)', `BR${String(n).padStart(3, '0')}`)) n += 1;
    q.run('UPDATE branches SET code = ? WHERE id = ?', `BR${String(n).padStart(3, '0')}`, newId);
  }
  return newId;
}

// Managers only ever get their own branch back.
router.get('/branches', (req, res) => {
  const list = isSuper(req.admin) ? allBranches() : allBranches().filter((b) => b.id === req.admin.branch_id);
  res.json({ branches: list.map(branchWithCounts) });
});

router.get('/branches/:id', (req, res) => {
  const b = getBranch(req.params.id);
  if (!b) throw new HttpError(404, 'Branch not found');
  assertBranchAccess(req, b.id);
  res.json({ branch: branchWithCounts(b) });
});

/**
 * Create a branch. copyFromBranchId copies that branch's product list, prices and alert levels
 * (stock starts at 0); without it the new branch starts with every active product at its base price.
 */
router.post('/branches', requireSuper, (req, res) => {
  const body = parse(branchSchema.extend({ copyFromBranchId: z.coerce.number().int().positive().optional().nullable() }), req.body);
  const db = require('../../db');
  const id = db.tx(() => {
    const newId = saveBranch(null, body);
    if (body.copyFromBranchId && getBranch(body.copyFromBranchId)) {
      q.run(
        `INSERT INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available)
         SELECT ?, product_id, price, mrp, 0, low_stock_threshold, is_available FROM branch_products WHERE branch_id = ?`,
        newId, body.copyFromBranchId
      );
    } else {
      q.run(
        `INSERT INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available)
         SELECT ?, id, price, mrp, 0, low_stock_threshold, 1 FROM products WHERE is_active = 1`,
        newId
      );
    }
    return newId;
  });
  invalidate('branches', 'catalog');
  res.status(201).json({ branch: branchWithCounts(getBranch(id)) });
});

router.put('/branches/:id', (req, res) => {
  const b = getBranch(req.params.id);
  if (!b) throw new HttpError(404, 'Branch not found');
  assertBranchAccess(req, b.id);
  // The saved map link only (branchOut fills in a generated one for display).
  const current = { ...branchOut(b), mapsUrl: b.maps_url || '' };
  let incoming = { ...(req.body || {}) };
  // Older dashboards send only the on/off switch.
  if (incoming.isActive !== undefined && !incoming.status) {
    incoming.status = incoming.isActive ? (current.status === 'INACTIVE' ? 'ACTIVE' : current.status) : 'INACTIVE';
  }
  if (!isSuper(req.admin)) {
    // A manager may only change hours, phone and delivery switches; everything else stays as it is.
    incoming = Object.fromEntries(Object.entries(incoming).filter(([k]) => MANAGER_FIELDS.includes(k)));
    if (incoming.status === 'INACTIVE') throw new HttpError(403, 'Only the Super Admin can make a branch inactive');
  }
  const next = incoming.status || current.status;
  if (next !== 'ACTIVE' && current.status === 'ACTIVE') {
    const othersOpen = allBranches().filter((x) => x.id !== b.id && x.is_active && x.status !== 'TEMP_CLOSED').length;
    if (!othersOpen) throw new HttpError(400, 'At least one branch must stay open for orders');
  }
  const body = parse(branchSchema, { ...current, ...incoming });
  saveBranch(b.id, body);
  invalidate('branches', 'catalog');
  res.json({ branch: branchWithCounts(getBranch(b.id)) });
});

// Branches with orders are kept for the records; they can be switched off instead.
router.delete('/branches/:id', requireSuper, (req, res) => {
  const b = getBranch(req.params.id);
  if (!b) throw new HttpError(404, 'Branch not found');
  if (allBranches().filter((x) => x.is_active && x.status !== 'TEMP_CLOSED' && x.id !== b.id).length === 0) {
    throw new HttpError(400, 'At least one branch must stay open for orders');
  }
  const used = q.get('SELECT COUNT(*) AS n FROM orders WHERE branch_id = ?', b.id).n;
  if (used) {
    q.run("UPDATE branches SET is_active = 0, status = 'INACTIVE' WHERE id = ?", b.id);
    invalidate('branches', 'catalog');
    return res.json({ archived: true, message: `${b.name} has ${used} orders, so it was made Inactive instead of deleted. Its order history is kept.` });
  }
  const db = require('../../db');
  db.tx(() => {
    q.run('UPDATE users SET branch_id = NULL WHERE branch_id = ?', b.id);
    q.run("UPDATE admins SET branch_id = NULL WHERE branch_id = ? AND role = 'SUPER_ADMIN'", b.id);
    q.run("DELETE FROM admins WHERE branch_id = ? AND role != 'SUPER_ADMIN'", b.id);
    q.run('DELETE FROM branches WHERE id = ?', b.id);
  });
  invalidate('branches', 'catalog');
  res.json({ ok: true });
});

// ---------- Staff (Super Admin only) ----------
const staffOut = (a) => ({
  id: a.id, name: a.name, email: a.email, role: a.role, branchId: a.branch_id, branchName: a.branch_name || null, phone: a.phone || null, createdAt: a.created_at,
});
const staffSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  role: z.enum(['SUPER_ADMIN', 'BRANCH_MANAGER', 'DELIVERY_PARTNER']).default('BRANCH_MANAGER'),
  phone: z.string().trim().regex(/^(\+91[\s-]?)?\d{10}$/, 'Enter a 10-digit mobile number').or(z.literal('')).nullable().optional(),
  branchId: z.coerce.number().int().positive().optional().nullable(),
  password: z.string().min(8, 'Use at least 8 characters').max(72).optional(),
});

/** A delivery partner with orders on the way cannot be removed or moved until those are finished or given to someone else. */
function assertNoOpenDeliveries(staff) {
  if (staff.role !== 'DELIVERY_PARTNER') return;
  const n = q.get("SELECT COUNT(*) AS n FROM orders WHERE partner_id = ? AND status NOT IN ('DELIVERED','CANCELLED')", staff.id).n;
  if (n) throw new HttpError(409, `${staff.name} still has ${n} ${n === 1 ? 'delivery' : 'deliveries'}. Give ${n === 1 ? 'it' : 'them'} to another partner first.`);
}

function checkStaff(body) {
  body.phone = body.phone ? body.phone.replace(/\D/g, '').slice(-10) : null;
  if (body.role !== 'SUPER_ADMIN') {
    if (!body.branchId || !getBranch(body.branchId)) {
      throw new HttpError(400, body.role === 'BRANCH_MANAGER' ? 'Choose the branch this manager runs' : 'Choose the branch this delivery partner works for');
    }
  } else {
    body.branchId = null;
  }
}

router.get('/staff', requireSuper, (req, res) => {
  const rows = q.all(
    `SELECT a.id, a.name, a.email, a.role, a.branch_id, a.phone, a.created_at, b.name AS branch_name
       FROM admins a LEFT JOIN branches b ON b.id = a.branch_id ORDER BY a.role DESC, b.sort_order, a.name`
  );
  res.json({ staff: rows.map(staffOut) });
});

router.post('/staff', requireSuper, (req, res) => {
  const body = parse(staffSchema.required({ password: true }), req.body);
  checkStaff(body);
  if (q.get('SELECT id FROM admins WHERE lower(email) = ?', body.email)) throw new HttpError(409, 'This email already has a login');
  const info = q.run(
    'INSERT INTO admins (name, email, password_hash, role, branch_id, phone) VALUES (?, ?, ?, ?, ?, ?)',
    body.name, body.email, bcrypt.hashSync(body.password, 10), body.role, body.branchId, body.phone
  );
  res.status(201).json({ staff: staffOut(q.get('SELECT a.*, b.name AS branch_name FROM admins a LEFT JOIN branches b ON b.id = a.branch_id WHERE a.id = ?', info.lastInsertRowid)) });
});

router.put('/staff/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id);
  const cur = q.get('SELECT * FROM admins WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Staff member not found');
  const body = parse(staffSchema, req.body);
  checkStaff(body);
  if (q.get('SELECT id FROM admins WHERE lower(email) = ? AND id != ?', body.email, id)) throw new HttpError(409, 'This email already has a login');
  const moved = cur.role !== body.role || cur.branch_id !== body.branchId;
  if (moved) assertNoOpenDeliveries(cur);
  if (cur.role === 'SUPER_ADMIN' && body.role !== 'SUPER_ADMIN') {
    const supers = q.get("SELECT COUNT(*) AS n FROM admins WHERE role = 'SUPER_ADMIN'").n;
    if (supers <= 1) throw new HttpError(400, 'Keep at least one Super Admin');
  }
  q.run('UPDATE admins SET name = ?, email = ?, role = ?, branch_id = ?, phone = ? WHERE id = ?', body.name, body.email, body.role, body.branchId, body.phone, id);
  q.run("UPDATE orders SET partner_name = ? WHERE partner_id = ? AND status NOT IN ('DELIVERED','CANCELLED')", body.name, id);
  if (moved) dropStaff(id);
  // A new password signs them out of the app's push alerts until they sign in again.
  if (body.password) q.run('UPDATE admins SET password_hash = ?, push_token = NULL WHERE id = ?', bcrypt.hashSync(body.password, 10), id);
  res.json({ staff: staffOut(q.get('SELECT a.*, b.name AS branch_name FROM admins a LEFT JOIN branches b ON b.id = a.branch_id WHERE a.id = ?', id)) });
});

router.delete('/staff/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.admin.id) throw new HttpError(400, "You can't delete your own login");
  const cur = q.get('SELECT id, name, role FROM admins WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'Staff member not found');
  assertNoOpenDeliveries(cur);
  if (cur.role === 'SUPER_ADMIN' && q.get("SELECT COUNT(*) AS n FROM admins WHERE role = 'SUPER_ADMIN'").n <= 1) {
    throw new HttpError(400, 'Keep at least one Super Admin');
  }
  q.run('DELETE FROM admins WHERE id = ?', id);
  dropStaff(id);
  res.json({ ok: true });
});

module.exports = router;
