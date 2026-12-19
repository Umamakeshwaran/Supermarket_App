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

router.post('/categories', (req, res) => {
  const b = parse(categorySchema, req.body);
  if (q.get('SELECT 1 FROM categories WHERE lower(name) = lower(?)', b.name)) throw new HttpError(409, 'Category already exists');
  const info = q.run(
    'INSERT INTO categories (name, emoji, color, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    b.name, b.emoji, b.color, b.imageUrl, b.sortOrder, b.isActive
  );
  res.status(201).json({ category: fmt.category(q.get('SELECT * FROM categories WHERE id = ?', info.lastInsertRowid)) });
});

router.put('/categories/:id', (req, res) => {
  const b = parse(categorySchema, req.body);
  const id = Number(req.params.id);
  if (!q.get('SELECT 1 FROM categories WHERE id = ?', id)) throw new HttpError(404, 'Category not found');
  q.run(
    'UPDATE categories SET name = ?, emoji = ?, color = ?, image_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
    b.name, b.emoji, b.color, b.imageUrl, b.sortOrder, b.isActive, id
  );
  res.json({ category: fmt.category(q.get('SELECT * FROM categories WHERE id = ?', id)) });
});

router.delete('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const n = q.get('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', id).n;
  if (n > 0) throw new HttpError(409, `Move or delete the ${n} product(s) in this category first`);
  q.run('DELETE FROM categories WHERE id = ?', id);
  res.json({ ok: true });
});

// ---------- Products ----------
const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  price: z.coerce.number().positive('Price must be greater than 0'),
  mrp: z.coerce.number().positive().nullable().optional(),
  unit: z.string().trim().min(1).max(30).default('1 pc'),
  stock: z.coerce.number().int().min(0).default(0),
  lowStockThreshold: z.coerce.number().int().min(0).default(10),
  maxPerOrder: z.coerce.number().int().min(1).max(100).default(10),
  imageUrl: z.string().max(500).optional().nullable(),
  emoji: z.string().max(8).optional().nullable(),
  isFeatured: bool.default(false),
  isActive: bool.default(true),
}).refine((b) => !b.mrp || b.mrp >= b.price, { message: 'MRP must be greater than or equal to the selling price', path: ['mrp'] });

const productSelect = `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

router.get('/products', (req, res) => {
  const { search, category, stock } = req.query;
  const where = ['1=1'];
  const params = [];
  if (search) {
    where.push('(p.name LIKE ? OR p.description LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category) {
    where.push('p.category_id = ?');
    params.push(Number(category));
  }
  if (stock === 'low') where.push('p.stock > 0 AND p.stock <= p.low_stock_threshold');
  if (stock === 'out') where.push('p.stock <= 0');
  const rows = q.all(`${productSelect} WHERE ${where.join(' AND ')} ORDER BY p.name`, ...params);
  res.json({ products: rows.map(fmt.product) });
});

router.get('/products/:id', (req, res) => {
  const row = q.get(`${productSelect} WHERE p.id = ?`, Number(req.params.id));
  if (!row) throw new HttpError(404, 'Product not found');
  const movements = q.all('SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 50', row.id);
  res.json({ product: fmt.product(row), movements });
});

router.post('/products', (req, res) => {
  const b = parse(productSchema, req.body);
  const id = tx(() => {
    const info = q.run(
      `INSERT INTO products (name, description, category_id, price, mrp, unit, stock, low_stock_threshold, max_per_order,
         image_url, emoji, is_featured, is_active) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      b.name, b.description, b.categoryId, b.price, b.mrp, b.unit, b.lowStockThreshold, b.maxPerOrder,
      b.imageUrl, b.emoji, b.isFeatured, b.isActive
    );
    const newId = Number(info.lastInsertRowid);
    if (b.stock > 0) adjustStock(newId, b.stock, 'INITIAL', 'Product created');
    return newId;
  });
  res.status(201).json({ product: fmt.product(q.get(`${productSelect} WHERE p.id = ?`, id)) });
});

router.put('/products/:id', (req, res) => {
  const b = parse(productSchema, req.body);
  const id = Number(req.params.id);
  const existing = q.get('SELECT * FROM products WHERE id = ?', id);
  if (!existing) throw new HttpError(404, 'Product not found');
  tx(() => {
    q.run(
      `UPDATE products SET name = ?, description = ?, category_id = ?, price = ?, mrp = ?, unit = ?, low_stock_threshold = ?,
         max_per_order = ?, image_url = ?, emoji = ?, is_featured = ?, is_active = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      b.name, b.description, b.categoryId, b.price, b.mrp, b.unit, b.lowStockThreshold, b.maxPerOrder,
      b.imageUrl, b.emoji, b.isFeatured, b.isActive, id
    );
    if (b.stock !== existing.stock) {
      const after = adjustStock(id, b.stock - existing.stock, 'ADJUST', 'Edited in product form');
      stockAlert(existing.stock, after);
    }
  });
  res.json({ product: fmt.product(q.get(`${productSelect} WHERE p.id = ?`, id)) });
});

router.delete('/products/:id', (req, res) => {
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

// ---------- Inventory ----------
router.post('/inventory/:id/adjust', (req, res) => {
  const b = parse(
    z.object({
      mode: z.enum(['add', 'remove', 'set']),
      quantity: z.coerce.number().int().min(0),
      note: z.string().trim().max(200).optional(),
    }),
    req.body
  );
  const id = Number(req.params.id);
  const p = q.get('SELECT * FROM products WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Product not found');
  let change = b.mode === 'add' ? b.quantity : b.mode === 'remove' ? -b.quantity : b.quantity - p.stock;
  if (p.stock + change < 0) throw new HttpError(400, `Cannot remove more than the ${p.stock} in stock`);
  if (change !== 0) {
    const after = tx(() => adjustStock(id, change, b.mode === 'add' ? 'RESTOCK' : 'ADJUST', b.note || null));
    stockAlert(p.stock, after);
  }
  res.json({ product: fmt.product(q.get(`${productSelect} WHERE p.id = ?`, id)) });
});

router.get('/inventory/movements', (req, res) => {
  const rows = q.all(
    `SELECT m.*, p.name AS product_name FROM stock_movements m JOIN products p ON p.id = m.product_id
      ORDER BY m.id DESC LIMIT 200`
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
  isActive: bool.default(true),
  sortOrder: z.coerce.number().int().default(0),
});
const offerOut = (o) => ({
  id: o.id, title: o.title, subtitle: o.subtitle, badge: o.badge, color: o.color, emoji: o.emoji,
  categoryId: o.category_id, productId: o.product_id, isActive: !!o.is_active, sortOrder: o.sort_order,
});

router.get('/offers', (req, res) => res.json({ offers: q.all('SELECT * FROM offers ORDER BY sort_order, id').map(offerOut) }));

router.post('/offers', (req, res) => {
  const b = parse(offerSchema, req.body);
  const info = q.run(
    'INSERT INTO offers (title, subtitle, badge, color, emoji, category_id, product_id, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    b.title, b.subtitle, b.badge, b.color, b.emoji, b.categoryId, b.productId, b.isActive, b.sortOrder
  );
  res.status(201).json({ offer: offerOut(q.get('SELECT * FROM offers WHERE id = ?', info.lastInsertRowid)) });
});

router.put('/offers/:id', (req, res) => {
  const b = parse(offerSchema, req.body);
  const id = Number(req.params.id);
  q.run(
    'UPDATE offers SET title = ?, subtitle = ?, badge = ?, color = ?, emoji = ?, category_id = ?, product_id = ?, is_active = ?, sort_order = ? WHERE id = ?',
    b.title, b.subtitle, b.badge, b.color, b.emoji, b.categoryId, b.productId, b.isActive, b.sortOrder, id
  );
  const row = q.get('SELECT * FROM offers WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Offer not found');
  res.json({ offer: offerOut(row) });
});

router.delete('/offers/:id', (req, res) => {
  q.run('DELETE FROM offers WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

module.exports = router;
