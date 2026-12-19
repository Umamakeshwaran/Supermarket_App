// Admin: daily / weekly / monthly sales and inventory reports (+ CSV export).
const express = require('express');
const { q } = require('../../db');
const { istDate, addDays, sqlIstDate, istRangeUtc } = require('../../lib/time');
const fmt = require('../../lib/format');

const router = express.Router();
const isYmd = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));


function bucketExpr(period) {
  const d = sqlIstDate('o.created_at');
  if (period === 'monthly') return `strftime('%Y-%m', ${d})`;
  // ISO-like week starting Monday: date of that Monday
  if (period === 'weekly') return `date(${d}, '-' || ((strftime('%w', ${d}) + 6) % 7) || ' days')`;
  return d;
}

function defaultRange(period) {
  const today = istDate();
  if (period === 'monthly') return [addDays(today, -365), today];
  if (period === 'weekly') return [addDays(today, -7 * 12), today];
  return [addDays(today, -29), today];
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

router.get('/reports/sales', (req, res) => {
  const period = ['daily', 'weekly', 'monthly'].includes(req.query.period) ? req.query.period : 'daily';
  const [defFrom, defTo] = defaultRange(period);
  const from = isYmd(req.query.from) ? req.query.from : defFrom;
  const to = isYmd(req.query.to) ? req.query.to : defTo;
  const b = bucketExpr(period);
  const range = 'o.created_at >= ? AND o.created_at < ?'; // index-friendly; see istRangeUtc
  const [fromUtc, toUtc] = istRangeUtc(from, to);

  const series = q.all(
    `SELECT ${b} AS period,
            COUNT(*) AS orders,
            SUM(CASE WHEN o.status != 'CANCELLED' THEN o.total ELSE 0 END) AS gross_sales,
            SUM(CASE WHEN o.status = 'DELIVERED' THEN o.total ELSE 0 END) AS delivered_sales,
            SUM(CASE WHEN o.payment_status = 'PAID' THEN o.total ELSE 0 END) AS collected,
            SUM(CASE WHEN o.payment_status = 'PAID' AND o.payment_method = 'COD' THEN o.total ELSE 0 END) AS cash_collected,
            SUM(CASE WHEN o.payment_status = 'PAID' AND o.payment_method = 'UPI' THEN o.total ELSE 0 END) AS upi_collected,
            SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
            SUM(CASE WHEN o.status != 'CANCELLED' THEN o.delivery_charge ELSE 0 END) AS delivery_charges
       FROM orders o WHERE ${range} GROUP BY period ORDER BY period`,
    fromUtc, toUtc
  ).map((r) => ({ ...r, avg_order_value: r.orders - r.cancelled > 0 ? Math.round((r.gross_sales / (r.orders - r.cancelled)) * 100) / 100 : 0 }));

  const summary = q.get(
    `SELECT COUNT(*) AS orders,
            COALESCE(SUM(CASE WHEN o.status != 'CANCELLED' THEN o.total END),0) AS gross_sales,
            COALESCE(SUM(CASE WHEN o.status = 'DELIVERED' THEN o.total END),0) AS delivered_sales,
            COALESCE(SUM(CASE WHEN o.payment_status = 'PAID' THEN o.total END),0) AS collected,
            COALESCE(SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 END),0) AS cancelled,
            COALESCE(SUM(CASE WHEN o.delivery_type = 'IMMEDIATE' THEN 1 END),0) AS immediate_orders,
            COALESCE(SUM(CASE WHEN o.delivery_type = 'REGULAR' THEN 1 END),0) AS regular_orders
       FROM orders o WHERE ${range}`,
    fromUtc, toUtc
  );

  // One pass over the order lines, grouped by product; top products and category totals are both
  // derived from it (was two separate scans of the same rows).
  const perProduct = q.all(
    `SELECT oi.product_id, oi.name, COALESCE(c.name, 'Uncategorised') AS category,
            SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
      WHERE o.status != 'CANCELLED' AND ${range}
      GROUP BY oi.product_id, oi.name`,
    fromUtc, toUtc
  );
  const round2 = (n) => Math.round(n * 100) / 100;
  const topProducts = [...perProduct]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10)
    .map(({ product_id, name, quantity, revenue }) => ({ product_id, name, quantity, revenue }));
  const catMap = new Map();
  for (const r of perProduct) {
    const c = catMap.get(r.category) || { category: r.category, quantity: 0, revenue: 0 };
    c.quantity += r.quantity;
    c.revenue = round2(c.revenue + r.revenue);
    catMap.set(r.category, c);
  }
  const byCategory = [...catMap.values()].sort((a, b) => b.revenue - a.revenue);

  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="sales-${period}-${from}-to-${to}.csv"`);
    return res.send(toCsv(series));
  }
  res.json({ period, from, to, summary, series, topProducts, byCategory });
});

router.get('/reports/inventory', (req, res) => {
  const products = q.all(
    // Movements for the last 30 days are summed once per product (was 2 sub-queries per product).
    `SELECT p.*, c.name AS category_name,
       COALESCE(m.sold, 0) AS sold_30d, COALESCE(m.restocked, 0) AS restocked_30d
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN (
       SELECT product_id,
              SUM(CASE WHEN reason = 'ORDER' THEN -change ELSE 0 END) AS sold,
              SUM(CASE WHEN reason = 'RESTOCK' THEN change ELSE 0 END) AS restocked
         FROM stock_movements
        WHERE created_at >= ? AND reason IN ('ORDER', 'RESTOCK')
        GROUP BY product_id
     ) m ON m.product_id = p.id
     WHERE p.is_active = 1 ORDER BY p.stock ASC`,
    new Date(Date.now() - 30 * 86400000).toISOString()
  ).map((p) => ({
    ...fmt.product(p),
    sold30d: p.sold_30d,
    restocked30d: p.restocked_30d,
    stockValue: Math.round(p.stock * p.price * 100) / 100,
    daysOfCover: p.sold_30d > 0 ? Math.round((p.stock / (p.sold_30d / 30)) * 10) / 10 : null,
  }));
  const summary = {
    totalProducts: products.length,
    totalUnits: products.reduce((s, p) => s + p.stock, 0),
    stockValue: Math.round(products.reduce((s, p) => s + p.stockValue, 0) * 100) / 100,
    lowStock: products.filter((p) => p.stockStatus === 'LOW_STOCK').length,
    outOfStock: products.filter((p) => p.stockStatus === 'OUT_OF_STOCK').length,
  };
  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="inventory-${istDate()}.csv"`);
    return res.send(toCsv(products.map((p) => ({
      id: p.id, name: p.name, category: p.categoryName, unit: p.unit, price: p.price, stock: p.stock,
      low_stock_threshold: p.lowStockThreshold, status: p.stockStatus, sold_30d: p.sold30d,
      restocked_30d: p.restocked30d, stock_value: p.stockValue, days_of_cover: p.daysOfCover,
    }))));
  }
  res.json({ summary, products });
});

module.exports = router;
