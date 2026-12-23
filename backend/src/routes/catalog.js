const express = require('express');
const { q, getSettings } = require('../db');
const fmt = require('../lib/format');
const { immediateAvailability, regularSchedule } = require('../lib/delivery');
const { cached } = require('../lib/cache');
const { recommend, requestBranch, branchOut, getBranch } = require('../lib/branches');
const { BRANCH_PRODUCT_COLS } = require('../lib/orders');
const { stockVersion } = require('../lib/notify');

const router = express.Router();
const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// ---------- Branches ----------
// Branches sorted by distance from the customer (when lat/lng are given), with the one to suggest.
router.get('/branches', (req, res) => {
  const pincode = /^\d{6}$/.test(String(req.query.pincode || '')) ? String(req.query.pincode) : null;
  res.json(recommend({ lat: num(req.query.lat), lng: num(req.query.lng), pincode }));
});

router.get('/branches/:id', (req, res) => {
  const b = getBranch(req.params.id);
  if (!b || !b.is_active) return res.status(404).json({ error: 'Branch not found' });
  res.json({ branch: branchOut(b, { lat: num(req.query.lat), lng: num(req.query.lng), pincode: req.query.pincode }) });
});

// Rarely-changing responses: let clients reuse their copy but check back each time (cheap 304 via ETag).
const revalidate = (res) => res.set('Cache-Control', 'no-cache');

router.get('/store', (req, res) => {
  const s = getSettings();
  const b = requestBranch(req);
  revalidate(res);
  res.json({
    name: s.store_name,
    phone: b.phone || s.store_phone,
    upiId: s.store_upi_id,
    openTime: b.open_time,
    closeTime: b.close_time,
    branch: branchOut(b),
    freeDeliveryAbove: Number(s.free_delivery_above),
    regularCharge: Number(s.regular_charge),
    immediateCharge: Number(s.immediate_charge),
    minOrderAmount: Number(s.min_order_amount),
    currency: 'INR',
    returnHomeMinutes: Number(s.return_home_minutes) || 5,
  });
});

router.get('/categories', (req, res) => {
  revalidate(res);
  const b = requestBranch(req);
  // Product counts are for the customer's branch.
  const rows = cached(`public:categories:${b.id}`, ['catalog'], () => q.all(
    `SELECT c.*, COALESCE(pc.n, 0) AS product_count
       FROM categories c
       LEFT JOIN (SELECT p.category_id, COUNT(*) AS n FROM products p
                    JOIN branch_products bp ON bp.product_id = p.id AND bp.branch_id = ? AND bp.is_available = 1
                   WHERE p.is_active = 1 GROUP BY p.category_id) pc ON pc.category_id = c.id
      WHERE c.is_active = 1 ORDER BY c.sort_order, c.name`,
    b.id
  ));
  res.json({ categories: rows.map(fmt.category) });
});

const SORTS = {
  popular: 'p.is_featured DESC, p.name',
  price_asc: 'bp.price ASC',
  price_desc: 'bp.price DESC',
  name: 'p.name ASC',
  discount: '(COALESCE(bp.mrp, bp.price) - bp.price) / COALESCE(bp.mrp, bp.price) DESC',
  newest: 'p.created_at DESC',
};

// Changes whenever the branch's products or stock change. The app asks this when it comes back to the front, or
// every 30 seconds while the live connection is down, and reloads its products when the answer is different.
router.get('/stock/version', (req, res) => {
  const b = requestBranch(req);
  res.set('Cache-Control', 'no-store');
  res.json({ branchId: b.id, version: stockVersion(b.id) });
});

// Only products the branch sells, with the branch's price and stock.
router.get('/products', (req, res) => {
  const { search, category, featured, inStock, minPrice, maxPrice, onOffer, sort, ids } = req.query;
  const b = requestBranch(req);
  const where = ['p.is_active = 1', 'bp.is_available = 1'];
  const params = [b.id];
  if (ids) {
    // The app re-prices its cart at a newly chosen branch with ?ids=1,2,3
    const list = String(ids).split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    where.push(list.length ? `p.id IN (${list.map(() => '?').join(',')})` : '0');
    params.push(...list);
  }
  if (search) {
    where.push('(p.name LIKE ? OR p.description LIKE ? OR c.name LIKE ?)');
    const s = `%${String(search).trim()}%`;
    params.push(s, s, s);
  }
  if (category) {
    where.push('p.category_id = ?');
    params.push(Number(category));
  }
  if (featured === 'true') where.push('p.is_featured = 1');
  if (inStock === 'true') where.push('bp.stock > 0');
  if (onOffer === 'true') where.push('bp.mrp IS NOT NULL AND bp.mrp > bp.price');
  if (minPrice) {
    where.push('bp.price >= ?');
    params.push(Number(minPrice));
  }
  if (maxPrice) {
    where.push('bp.price <= ?');
    params.push(Number(maxPrice));
  }
  const limit = Math.min(500, Math.max(1, Math.floor(num(req.query.limit) ?? 500)));
  const rows = q.all(
    `SELECT ${BRANCH_PRODUCT_COLS}, c.name AS category_name FROM products p
       JOIN branch_products bp ON bp.product_id = p.id AND bp.branch_id = ?
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE ${where.join(' AND ')} ORDER BY ${SORTS[sort] || SORTS.popular} LIMIT ${limit}`,
    ...params
  );
  res.json({ products: rows.map(fmt.product) });
});

router.get('/products/:id', (req, res) => {
  const b = requestBranch(req);
  const row = q.get(
    `SELECT ${BRANCH_PRODUCT_COLS}, c.name AS category_name FROM products p
       JOIN branch_products bp ON bp.product_id = p.id AND bp.branch_id = ?
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.id = ? AND p.is_active = 1 AND bp.is_available = 1`,
    b.id, Number(req.params.id)
  );
  if (!row) return res.status(404).json({ error: `This product is not sold at ${b.name}` });
  res.json({ product: fmt.product(row) });
});

// The newest offer customers were told about (last 3 days) at this branch; the app shows it once as a pop-up.
router.get('/offers/announcement', (req, res) => {
  const b = requestBranch(req);
  const since = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const o = q.get(
    'SELECT * FROM offers WHERE is_active = 1 AND notified_at > ? AND (branch_id IS NULL OR branch_id = ?) ORDER BY notified_at DESC LIMIT 1',
    since, b.id
  );
  res.json({
    offer: o ? {
      id: o.id, title: o.title, subtitle: o.subtitle, badge: o.badge, color: o.color, emoji: o.emoji,
      categoryId: o.category_id, notifiedAt: o.notified_at,
    } : null,
  });
});

router.get('/offers', (req, res) => {
  revalidate(res);
  const b = requestBranch(req);
  // Offers for every branch plus the ones for this branch only.
  const rows = cached(`public:offers:${b.id}`, ['catalog'], () =>
    q.all('SELECT * FROM offers WHERE is_active = 1 AND (branch_id IS NULL OR branch_id = ?) ORDER BY sort_order, id', b.id));
  res.json({
    offers: rows.map((o) => ({
      id: o.id, title: o.title, subtitle: o.subtitle, badge: o.badge, color: o.color, emoji: o.emoji,
      categoryId: o.category_id, productId: o.product_id,
    })),
  });
});

router.get('/delivery/options', (req, res) => {
  const s = getSettings();
  const b = requestBranch(req);
  res.json({
    branch: branchOut(b),
    immediate: { ...immediateAvailability(s, new Date(), b), charge: Number(s.immediate_charge) },
    regular: {
      enabled: !!b.regular_enabled && b.status !== 'TEMP_CLOSED',
      charge: Number(s.regular_charge),
      freeAbove: Number(s.free_delivery_above),
      days: regularSchedule(s, new Date(), b),
    },
  });
});

module.exports = router;
