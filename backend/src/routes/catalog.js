const express = require('express');
const { q, getSettings } = require('../db');
const fmt = require('../lib/format');
const { immediateAvailability, regularSchedule } = require('../lib/delivery');
const { cached } = require('../lib/cache');

const router = express.Router();

// Rarely-changing responses: let clients reuse their copy but check back each time (cheap 304 via ETag).
const revalidate = (res) => res.set('Cache-Control', 'no-cache');

router.get('/store', (req, res) => {
  const s = getSettings();
  revalidate(res);
  res.json({
    name: s.store_name,
    phone: s.store_phone,
    upiId: s.store_upi_id,
    openTime: s.store_open_time,
    closeTime: s.store_close_time,
    freeDeliveryAbove: Number(s.free_delivery_above),
    regularCharge: Number(s.regular_charge),
    immediateCharge: Number(s.immediate_charge),
    minOrderAmount: Number(s.min_order_amount),
    currency: 'INR',
  });
});

router.get('/categories', (req, res) => {
  revalidate(res);
  const rows = cached('public:categories', ['catalog'], () => q.all(
    `SELECT c.*, COALESCE(pc.n, 0) AS product_count
       FROM categories c
       LEFT JOIN (SELECT category_id, COUNT(*) AS n FROM products WHERE is_active = 1 GROUP BY category_id) pc ON pc.category_id = c.id
      WHERE c.is_active = 1 ORDER BY c.sort_order, c.name`
  ));
  res.json({ categories: rows.map(fmt.category) });
});

const SORTS = {
  popular: 'p.is_featured DESC, p.name',
  price_asc: 'p.price ASC',
  price_desc: 'p.price DESC',
  name: 'p.name ASC',
  discount: '(COALESCE(p.mrp, p.price) - p.price) / COALESCE(p.mrp, p.price) DESC',
  newest: 'p.created_at DESC',
};

router.get('/products', (req, res) => {
  const { search, category, featured, inStock, minPrice, maxPrice, onOffer, sort } = req.query;
  const where = ['p.is_active = 1'];
  const params = [];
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
  if (inStock === 'true') where.push('p.stock > 0');
  if (onOffer === 'true') where.push('p.mrp IS NOT NULL AND p.mrp > p.price');
  if (minPrice) {
    where.push('p.price >= ?');
    params.push(Number(minPrice));
  }
  if (maxPrice) {
    where.push('p.price <= ?');
    params.push(Number(maxPrice));
  }
  const rows = q.all(
    `SELECT p.*, c.name AS category_name FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE ${where.join(' AND ')} ORDER BY ${SORTS[sort] || SORTS.popular} LIMIT 500`,
    ...params
  );
  res.json({ products: rows.map(fmt.product) });
});

router.get('/products/:id', (req, res) => {
  const row = q.get(
    `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.id = ? AND p.is_active = 1`,
    Number(req.params.id)
  );
  if (!row) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: fmt.product(row) });
});

router.get('/offers', (req, res) => {
  revalidate(res);
  const rows = cached('public:offers', ['catalog'], () => q.all('SELECT * FROM offers WHERE is_active = 1 ORDER BY sort_order, id'));
  res.json({
    offers: rows.map((o) => ({
      id: o.id, title: o.title, subtitle: o.subtitle, badge: o.badge, color: o.color, emoji: o.emoji,
      categoryId: o.category_id, productId: o.product_id,
    })),
  });
});

router.get('/delivery/options', (req, res) => {
  const s = getSettings();
  res.json({
    immediate: { ...immediateAvailability(s), charge: Number(s.immediate_charge) },
    regular: {
      charge: Number(s.regular_charge),
      freeAbove: Number(s.free_delivery_above),
      days: regularSchedule(s),
    },
  });
});

module.exports = router;
