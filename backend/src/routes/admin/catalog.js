// Admin: products, categories, offers, image uploads and inventory.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../../config');
const { q, tx } = require('../../db');
const { parse, z, bool, HttpError } = require('../../lib/http');
const fmt = require('../../lib/format');
const { adjustStock, stockAlert } = require('../../lib/orders');
const { announceOffer } = require('../../lib/notify');
const { adminBranch, assertBranchAccess, requireSuper, isSuper, getBranch, allBranches } = require('../../lib/branches');

const router = express.Router();

// ---------- Image upload ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) return cb(new HttpError(400, 'Only JPG, PNG, WEBP or GIF images'));
    cb(null, true);
  },
});

router.post('/uploads', upload.single('image'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'No image received');
  // Stored as a relative path; API responses turn it into a full URL for the device asking (see lib/imageUrls.js).
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

// ---------- Categories ----------
const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  emoji: z.string().max(8).optional().nullable(),
  color: z.string().max(20).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: bool.default(true),
});

router.get('/categories', (req, res) => {
  const rows = q.all(
    `SELECT c.*, COALESCE(pc.n, 0) AS product_count
       FROM categories c
       LEFT JOIN (SELECT category_id, COUNT(*) AS n FROM products GROUP BY category_id) pc ON pc.category_id = c.id
      ORDER BY c.sort_order, c.name`
  );
  res.json({ categories: rows.map(fmt.category) });
});

router.post('/categories', requireSuper, (req, res) => {
  const b = parse(categorySchema, req.body);
  if (q.get('SELECT 1 FROM categories WHERE lower(name) = lower(?)', b.name)) throw new HttpError(409, 'Category already exists');
  const info = q.run(
    'INSERT INTO categories (name, emoji, color, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    b.name, b.emoji, b.color, b.imageUrl, b.sortOrder, b.isActive
  );
  res.status(201).json({ category: fmt.category(q.get('SELECT * FROM categories WHERE id = ?', info.lastInsertRowid)) });
});

router.put('/categories/:id', requireSuper, (req, res) => {
  const b = parse(categorySchema, req.body);
  const id = Number(req.params.id);
  if (!q.get('SELECT 1 FROM categories WHERE id = ?', id)) throw new HttpError(404, 'Category not found');
  q.run(
    'UPDATE categories SET name = ?, emoji = ?, color = ?, image_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
    b.name, b.emoji, b.color, b.imageUrl, b.sortOrder, b.isActive, id
  );
  res.json({ category: fmt.category(q.get('SELECT * FROM categories WHERE id = ?', id)) });
});

router.delete('/categories/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id);
  const n = q.get('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', id).n;
  if (n > 0) throw new HttpError(409, `Move or delete the ${n} product(s) in this category first`);
  q.run('DELETE FROM categories WHERE id = ?', id);
  res.json({ ok: true });
});

// ---------- Products ----------
// One entry per branch in the product form: is it sold there, at what price, with how much stock.
const branchLine = z.object({
  branchId: z.coerce.number().int().positive(),
  isAvailable: bool.default(true),
  price: z.coerce.number().positive('Price must be greater than 0'),
  mrp: z.coerce.number().positive().nullable().optional(),
  stock: z.coerce.number().int().min(0).default(0),
  lowStockThreshold: z.coerce.number().int().min(0).default(10),
}).refine((b) => !b.mrp || b.mrp >= b.price, { message: 'Branch MRP must be at least the branch price', path: ['mrp'] });

// Barcodes are text, never numbers, so leading zeros survive. Spaces (as printed under the bars) are dropped.
const cleanBarcode = (v) => String(v ?? '').replace(/\s+/g, '');
const barcodeField = z.string({ error: 'Send the barcode as text' }).transform(cleanBarcode)
  .refine((v) => v.length <= 64, 'Barcode is too long (64 characters at most)')
  .refine((v) => /^[\x21-\x7e]*$/.test(v), 'Barcode can only have letters, numbers and symbols')
  .transform((v) => v || null);

/** A 12-digit UPC and the same code read as a 13-digit EAN (with a 0 in front) are one barcode. */
function barcodeForms(code) {
  if (/^\d{12}$/.test(code)) return [code, `0${code}`];
  if (/^0\d{12}$/.test(code)) return [code, code.slice(1)];
  return [code, code];
}

/** Other products (hidden ones too) that already use this barcode. */
function barcodeOwners(barcode, exceptId = 0) {
  if (!barcode) return [];
  return q.all('SELECT id, name, unit, is_active FROM products WHERE barcode IN (?, ?) AND id != ? ORDER BY name LIMIT 5', ...barcodeForms(barcode), exceptId)
    .map((r) => ({ id: r.id, name: r.name, unit: r.unit, isActive: !!r.is_active }));
}

/** Refuse a barcode another product has, unless the admin saw the warning and chose to save anyway. */
function checkBarcode(b, exceptId) {
  if (b.allowDuplicateBarcode) return;
  const duplicates = barcodeOwners(b.barcode, exceptId);
  if (duplicates.length) {
    throw new HttpError(409, `Barcode ${b.barcode} is already used by ${duplicates.map((d) => `"${d.name}"`).join(', ')}`, { code: 'DUPLICATE_BARCODE', duplicates });
  }
}

/** Search terms for barcode columns: [as typed, as the other UPC/EAN form], ready for LIKE. */
const barcodeLike = (search) => barcodeForms(cleanBarcode(search)).map((c) => `%${c}%`);

const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  // Base price/MRP/alert level: the defaults for branches (and for a branch added later).
  price: z.coerce.number().positive('Price must be greater than 0'),
  mrp: z.coerce.number().positive().nullable().optional(),
  unit: z.string().trim().min(1).max(30).default('1 pc'),
  stock: z.coerce.number().int().min(0).default(0), // older clients: stock for every branch when no branches are sent
  lowStockThreshold: z.coerce.number().int().min(0).default(10),
  maxPerOrder: z.coerce.number().int().min(1).max(100).default(10),
  imageUrl: z.string().max(500).optional().nullable(),
  emoji: z.string().max(8).optional().nullable(),
  barcode: barcodeField.nullable().optional(),
  allowDuplicateBarcode: bool.default(false),
  isFeatured: bool.default(false),
  isActive: bool.default(true),
  branches: z.array(branchLine).optional(),
}).refine((b) => !b.mrp || b.mrp >= b.price, { message: 'MRP must be greater than or equal to the selling price', path: ['mrp'] });

const productSelect = `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id`;
const BP_COLS = `p.id, p.name, p.description, p.category_id, p.unit, p.max_per_order, p.image_url, p.emoji, p.is_featured, p.barcode,
  p.is_active, p.created_at, p.updated_at, bp.branch_id, bp.price, bp.mrp, bp.stock, bp.low_stock_threshold, bp.is_available,
  c.name AS category_name, b.name AS branch_name`;

/** Each product's figures at every branch: [{ branchId, branchName, isAvailable, price, mrp, stock, ... }] */
function branchLines(productIds) {
  const map = new Map();
  if (!productIds.length) return map;
  const rows = [];
  // Chunk to stay under SQLite's parameter limit on large catalogues.
  for (let i = 0; i < productIds.length; i += 500) {
    const ids = productIds.slice(i, i + 500);
    rows.push(...q.all(
      `SELECT bp.*, b.name AS branch_name, b.sort_order FROM branch_products bp JOIN branches b ON b.id = bp.branch_id
        WHERE bp.product_id IN (${ids.map(() => '?').join(',')}) ORDER BY b.sort_order, b.id`,
      ...ids
    ));
  }
  for (const r of rows) {
    if (!map.has(r.product_id)) map.set(r.product_id, []);
    const st = fmt.product({ ...r, id: r.product_id });
    map.get(r.product_id).push({
      branchId: r.branch_id, branchName: r.branch_name, isAvailable: !!r.is_available,
      price: r.price, mrp: r.mrp, stock: r.stock, lowStockThreshold: r.low_stock_threshold, stockStatus: st.stockStatus,
    });
  }
  return map;
}

/** Product as the admin sees it: base details plus its branch lines; with a branch, that branch's price and stock on top. */
function productOut(row, lines, branchId) {
  const out = fmt.product(row);
  const list = lines || [];
  out.branches = list;
  out.branchCount = list.filter((l) => l.isAvailable).length;
  out.base = { price: row.price, mrp: row.mrp, lowStockThreshold: row.low_stock_threshold }; // defaults for branches
  if (branchId) {
    const l = list.find((x) => x.branchId === branchId);
    if (l) Object.assign(out, { price: l.price, mrp: l.mrp, stock: l.stock, lowStockThreshold: l.lowStockThreshold, stockStatus: l.stockStatus, branchId, isAvailable: l.isAvailable });
    out.discountPercent = out.mrp && out.mrp > out.price ? Math.round(((out.mrp - out.price) / out.mrp) * 100) : 0;
  } else {
    out.stock = list.filter((l) => l.isAvailable).reduce((n, l) => n + l.stock, 0); // total across branches
    const worst = list.filter((l) => l.isAvailable).map((l) => l.stockStatus);
    out.stockStatus = worst.includes('OUT_OF_STOCK') ? 'OUT_OF_STOCK' : worst.includes('LOW_STOCK') ? 'LOW_STOCK' : 'IN_STOCK';
  }
  return out;
}

function loadProduct(id, branchId) {
  const row = q.get(`${productSelect} WHERE p.id = ?`, id);
  return row ? productOut(row, branchLines([id]).get(id), branchId) : null;
}

/**
 * Products page. With a branch (?branch=, or a manager's branch) only the products that branch sells,
 * with its prices and stock; otherwise every product with a line per branch.
 */
router.get('/products', (req, res) => {
  const { search, category, stock } = req.query;
  const branchId = adminBranch(req);
  const where = ['1=1'];
  const params = [];
  if (search) {
    where.push('(p.name LIKE ? OR p.description LIKE ? OR p.barcode LIKE ? OR p.barcode LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, ...barcodeLike(search));
  }
  if (category) {
    where.push('p.category_id = ?');
    params.push(Number(category));
  }
  if (branchId) {
    where.push('EXISTS (SELECT 1 FROM branch_products bp WHERE bp.product_id = p.id AND bp.branch_id = ? AND bp.is_available = 1)');
    params.push(branchId);
  }
  // Stock filters look at the branch, or at any branch when viewing all of them.
  const bpScope = branchId ? 'bp.branch_id = ? AND ' : '';
  if (stock === 'low') {
    where.push(`EXISTS (SELECT 1 FROM branch_products bp WHERE ${bpScope}bp.product_id = p.id AND bp.is_available = 1 AND bp.stock > 0 AND bp.stock <= bp.low_stock_threshold)`);
    if (branchId) params.push(branchId);
  }
  if (stock === 'out') {
    where.push(`EXISTS (SELECT 1 FROM branch_products bp WHERE ${bpScope}bp.product_id = p.id AND bp.is_available = 1 AND bp.stock <= 0)`);
    if (branchId) params.push(branchId);
  }
  const rows = q.all(`${productSelect} WHERE ${where.join(' AND ')} ORDER BY p.name`, ...params);
  const lines = branchLines(rows.map((r) => r.id));
  res.json({ branchId, products: rows.map((r) => productOut(r, lines.get(r.id), branchId)) });
});

// Which other products have this barcode (?except= the product being edited). Used for the warning in the form.
router.get('/products/barcode-check', (req, res) => {
  res.json({ duplicates: barcodeOwners(cleanBarcode(req.query.barcode), Number(req.query.except) || 0) });
});

router.get('/products/:id', (req, res) => {
  const branchId = adminBranch(req);
  const product = loadProduct(Number(req.params.id), branchId);
  if (!product) throw new HttpError(404, 'Product not found');
  const movements = q.all(
    `SELECT m.*, b.name AS branch_name FROM stock_movements m LEFT JOIN branches b ON b.id = m.branch_id
      WHERE m.product_id = ? ${branchId ? 'AND m.branch_id = ?' : ''} ORDER BY m.id DESC LIMIT 50`,
    product.id, ...(branchId ? [branchId] : [])
  );
  res.json({ product, movements });
});

/** Write the product's branch lines; stock differences are recorded as stock movements at each branch. */
function saveBranchLines(productId, b, isNew) {
  const branches = allBranches();
  // No branch list (older clients): sell at every branch at the base price, with the same opening stock.
  const lines = b.branches || branches.map((br) => ({
    branchId: br.id, isAvailable: true, price: b.price, mrp: b.mrp, stock: b.stock, lowStockThreshold: b.lowStockThreshold,
  }));
  const alerts = [];
  for (const l of lines) {
    if (!getBranch(l.branchId)) throw new HttpError(400, 'Unknown branch in the product form');
    const cur = q.get('SELECT * FROM branch_products WHERE branch_id = ? AND product_id = ?', l.branchId, productId);
    if (!cur) {
      q.run(
        `INSERT INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
        l.branchId, productId, l.price, l.mrp ?? null, l.lowStockThreshold, l.isAvailable ? 1 : 0
      );
    } else {
      q.run(
        `UPDATE branch_products SET price = ?, mrp = ?, low_stock_threshold = ?, is_available = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE branch_id = ? AND product_id = ?`,
        l.price, l.mrp ?? null, l.lowStockThreshold, l.isAvailable ? 1 : 0, l.branchId, productId
      );
    }
    const before = cur ? cur.stock : 0;
    if (l.stock !== before) {
      const after = adjustStock(l.branchId, productId, l.stock - before, isNew || !cur ? 'INITIAL' : 'ADJUST', isNew ? 'Product created' : 'Edited in product form');
      if (after) alerts.push([before, after]);
    }
  }
  if (!lines.some((l) => l.isAvailable)) throw new HttpError(400, 'Choose at least one branch that sells this product');
  return alerts;
}

router.post('/products', requireSuper, (req, res) => {
  const b = parse(productSchema, req.body);
  checkBarcode(b);
  const id = tx(() => {
    const info = q.run(
      `INSERT INTO products (name, description, category_id, price, mrp, unit, stock, low_stock_threshold, max_per_order,
         image_url, emoji, is_featured, is_active, barcode) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      b.name, b.description, b.categoryId, b.price, b.mrp, b.unit, b.lowStockThreshold, b.maxPerOrder,
      b.imageUrl, b.emoji, b.isFeatured, b.isActive, b.barcode
    );
    const newId = Number(info.lastInsertRowid);
    saveBranchLines(newId, b, true);
    return newId;
  });
  res.status(201).json({ product: loadProduct(id) });
});

router.put('/products/:id', requireSuper, (req, res) => {
  const b = parse(productSchema, req.body);
  const id = Number(req.params.id);
  const existing = q.get('SELECT * FROM products WHERE id = ?', id);
  if (!existing) throw new HttpError(404, 'Product not found');
  if (b.barcode === undefined) b.barcode = existing.barcode; // older clients don't send it: keep it
  if (b.barcode !== existing.barcode) checkBarcode(b, id);
  const alerts = tx(() => {
    q.run(
      `UPDATE products SET name = ?, description = ?, category_id = ?, price = ?, mrp = ?, unit = ?, low_stock_threshold = ?,
         max_per_order = ?, image_url = ?, emoji = ?, is_featured = ?, is_active = ?, barcode = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      b.name, b.description, b.categoryId, b.price, b.mrp, b.unit, b.lowStockThreshold, b.maxPerOrder,
      b.imageUrl, b.emoji, b.isFeatured, b.isActive, b.barcode, id
    );
    // Older clients send no branch list: leave the branches as they are.
    return b.branches ? saveBranchLines(id, b, false) : [];
  });
  alerts.forEach(([before, after]) => stockAlert(before, after));
  res.json({ product: loadProduct(id) });
});

// A branch manager (or the Super Admin) sets one branch's price, stock and availability for a product.
router.put('/products/:id/branches/:branchId', (req, res) => {
  const id = Number(req.params.id);
  const branchId = Number(req.params.branchId);
  assertBranchAccess(req, branchId);
  if (!getBranch(branchId)) throw new HttpError(404, 'Branch not found');
  if (!q.get('SELECT id FROM products WHERE id = ?', id)) throw new HttpError(404, 'Product not found');
  const l = parse(branchLine, { ...req.body, branchId });
  const alerts = tx(() => {
    const cur = q.get('SELECT * FROM branch_products WHERE branch_id = ? AND product_id = ?', branchId, id);
    if (!cur) {
      q.run('INSERT INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available) VALUES (?, ?, ?, ?, 0, ?, ?)',
        branchId, id, l.price, l.mrp ?? null, l.lowStockThreshold, l.isAvailable ? 1 : 0);
    } else {
      q.run(`UPDATE branch_products SET price = ?, mrp = ?, low_stock_threshold = ?, is_available = ?,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE branch_id = ? AND product_id = ?`,
        l.price, l.mrp ?? null, l.lowStockThreshold, l.isAvailable ? 1 : 0, branchId, id);
    }
    const before = cur ? cur.stock : 0;
    if (l.stock === before) return [];
    return [[before, adjustStock(branchId, id, l.stock - before, cur ? 'ADJUST' : 'INITIAL', 'Edited branch price & stock')]];
  });
  alerts.forEach(([before, after]) => after && stockAlert(before, after));
  res.json({ product: loadProduct(id, branchId) });
});

router.delete('/products/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id);
  const used = q.get('SELECT COUNT(*) AS n FROM order_items WHERE product_id = ?', id).n;
  if (used > 0) {
    // Keep order history intact: hide instead of hard delete.
    q.run('UPDATE products SET is_active = 0 WHERE id = ?', id);
    return res.json({ ok: true, archived: true, message: 'Product has past orders, so it was hidden instead of deleted' });
  }
  q.run('DELETE FROM products WHERE id = ?', id);
  res.json({ ok: true, archived: false });
});

// ---------- Inventory (one row per branch and product) ----------
router.get('/inventory', (req, res) => {
  const { search, category, stock } = req.query;
  const branchId = adminBranch(req);
  const where = ['p.is_active = 1', 'bp.is_available = 1'];
  const params = [];
  if (branchId) {
    where.push('bp.branch_id = ?');
    params.push(branchId);
  }
  if (search) {
    where.push('(p.name LIKE ? OR p.barcode LIKE ? OR p.barcode LIKE ?)');
    params.push(`%${search}%`, ...barcodeLike(search));
  }
  if (category) {
    where.push('p.category_id = ?');
    params.push(Number(category));
  }
  if (stock === 'low') where.push('bp.stock > 0 AND bp.stock <= bp.low_stock_threshold');
  if (stock === 'out') where.push('bp.stock <= 0');
  const rows = q.all(
    `SELECT ${BP_COLS} FROM branch_products bp
       JOIN products p ON p.id = bp.product_id
       JOIN branches b ON b.id = bp.branch_id
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE ${where.join(' AND ')} ORDER BY p.name, b.sort_order, b.id LIMIT 3000`,
    ...params
  );
  res.json({ branchId, items: rows.map((r) => ({ ...fmt.product(r), branchName: r.branch_name })) });
});

router.post('/inventory/:id/adjust', (req, res) => {
  const b = parse(
    z.object({
      mode: z.enum(['add', 'remove', 'set']),
      quantity: z.coerce.number().int().min(0),
      note: z.string().trim().max(200).optional(),
      branchId: z.coerce.number().int().positive().optional(),
    }),
    req.body
  );
  const id = Number(req.params.id);
  // A manager always adjusts their own branch; the Super Admin names the branch.
  const branchId = isSuper(req.admin) ? b.branchId || adminBranch(req) : req.admin.branch_id;
  if (!branchId) throw new HttpError(400, 'Choose the branch whose stock you are changing');
  assertBranchAccess(req, branchId);
  const bp = q.get(
    'SELECT bp.*, p.name FROM branch_products bp JOIN products p ON p.id = bp.product_id WHERE bp.branch_id = ? AND bp.product_id = ?',
    branchId, id
  );
  if (!bp) throw new HttpError(404, 'This product is not set up at that branch');
  const change = b.mode === 'add' ? b.quantity : b.mode === 'remove' ? -b.quantity : b.quantity - bp.stock;
  if (bp.stock + change < 0) throw new HttpError(400, `Cannot remove more than the ${bp.stock} in stock`);
  if (change !== 0) {
    const after = tx(() => adjustStock(branchId, id, change, b.mode === 'add' ? 'RESTOCK' : 'ADJUST', b.note || null));
    stockAlert(bp.stock, after);
  }
  const row = q.get(
    `SELECT ${BP_COLS} FROM branch_products bp JOIN products p ON p.id = bp.product_id JOIN branches b ON b.id = bp.branch_id
       LEFT JOIN categories c ON c.id = p.category_id WHERE bp.branch_id = ? AND bp.product_id = ?`,
    branchId, id
  );
  res.json({ product: { ...fmt.product(row), branchName: row.branch_name } });
});

router.get('/inventory/movements', (req, res) => {
  const branchId = adminBranch(req);
  const rows = q.all(
    `SELECT m.*, p.name AS product_name, b.name AS branch_name FROM stock_movements m
       JOIN products p ON p.id = m.product_id LEFT JOIN branches b ON b.id = m.branch_id
      ${branchId ? 'WHERE m.branch_id = ?' : ''} ORDER BY m.id DESC LIMIT 200`,
    ...(branchId ? [branchId] : [])
  );
  res.json({ movements: rows });
});

// ---------- Offers ----------
const offerSchema = z.object({
  title: z.string().trim().min(2).max(80),
  subtitle: z.string().trim().max(160).optional().nullable(),
  badge: z.string().trim().max(30).optional().nullable(),
  color: z.string().max(20).optional().nullable(),
  emoji: z.string().max(8).optional().nullable(),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  productId: z.coerce.number().int().positive().nullable().optional(),
  branchId: z.coerce.number().int().positive().nullable().optional(), // empty = shown at every branch
  isActive: bool.default(true),
  sortOrder: z.coerce.number().int().default(0),
  notify: bool.default(false), // tell customers about it (ignored while the offer is not active)
});
const offerOut = (o) => ({
  id: o.id, title: o.title, subtitle: o.subtitle, badge: o.badge, color: o.color, emoji: o.emoji,
  categoryId: o.category_id, productId: o.product_id, branchId: o.branch_id ?? null, branchName: getBranch(o.branch_id)?.name || null,
  isActive: !!o.is_active, sortOrder: o.sort_order, notifiedAt: o.notified_at || null,
});
const getOffer = (id) => q.get('SELECT * FROM offers WHERE id = ?', id);

/** Answer with the saved offer and, when asked, tell customers about it. */
function offerSaved(res, id, notify, status = 200) {
  const row = getOffer(id);
  const notified = notify && row.is_active ? announceOffer(row) : null;
  res.status(status).json({ offer: offerOut(getOffer(id)), notified });
}

router.get('/offers', (req, res) => {
  const branchId = adminBranch(req);
  const rows = branchId
    ? q.all('SELECT * FROM offers WHERE branch_id IS NULL OR branch_id = ? ORDER BY sort_order, id', branchId)
    : q.all('SELECT * FROM offers ORDER BY sort_order, id');
  res.json({ offers: rows.map(offerOut) });
});

router.post('/offers', requireSuper, (req, res) => {
  const b = parse(offerSchema, req.body);
  const info = q.run(
    'INSERT INTO offers (title, subtitle, badge, color, emoji, category_id, product_id, branch_id, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    b.title, b.subtitle, b.badge, b.color, b.emoji, b.categoryId, b.productId, b.branchId ?? null, b.isActive, b.sortOrder
  );
  offerSaved(res, info.lastInsertRowid, b.notify, 201);
});

router.put('/offers/:id', requireSuper, (req, res) => {
  const b = parse(offerSchema, req.body);
  const id = Number(req.params.id);
  q.run(
    'UPDATE offers SET title = ?, subtitle = ?, badge = ?, color = ?, emoji = ?, category_id = ?, product_id = ?, branch_id = ?, is_active = ?, sort_order = ? WHERE id = ?',
    b.title, b.subtitle, b.badge, b.color, b.emoji, b.categoryId, b.productId, b.branchId ?? null, b.isActive, b.sortOrder, id
  );
  if (!getOffer(id)) throw new HttpError(404, 'Offer not found');
  offerSaved(res, id, b.notify);
});

// Send (or send again) the notification for an offer without editing it.
router.post('/offers/:id/notify', requireSuper, (req, res) => {
  const row = getOffer(Number(req.params.id));
  if (!row) throw new HttpError(404, 'Offer not found');
  if (!row.is_active) throw new HttpError(400, 'This offer is not active. Make it active first.');
  if (row.notified_at && Date.now() - Date.parse(row.notified_at) < 60000) throw new HttpError(409, 'Customers were told about this offer less than a minute ago');
  offerSaved(res, row.id, true);
});

router.delete('/offers/:id', requireSuper, (req, res) => {
  q.run('DELETE FROM offers WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

module.exports = router;
