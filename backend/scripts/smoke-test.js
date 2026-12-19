// End-to-end smoke test against a running API: node scripts/smoke-test.js [baseUrl]
const BASE = (process.argv[2] || process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@freshmart.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@123';

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (msg) => console.log('  ✔', msg);

(async () => {
  console.log('Smoke test against', BASE);
  await call('GET', '/health'); ok('health');
  const mobile = '9' + String(Date.now()).slice(-9);
  const reg = await call('POST', '/auth/register', {
    name: 'Smoke Tester', mobile, password: 'secret123',
    address: { line1: '1 Test Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
  });
  ok(`registered customer ${mobile}`);
  const login = await call('POST', '/auth/login', { mobile, password: 'secret123' });
  const t = login.token; ok('customer login');
  await call('PUT', '/auth/me', { address: { line1: '2 New Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600002' } }, t); ok('profile update');
  const { categories } = await call('GET', '/categories'); ok(`${categories.length} categories`);
  const { products } = await call('GET', '/products?inStock=true'); ok(`${products.length} in-stock products`);
  const { products: found } = await call('GET', '/products?search=milk'); ok(`search "milk" -> ${found.length}`);
  const opts = await call('GET', '/delivery/options'); ok(`delivery options (immediate: ${opts.immediate.available ? 'yes' : 'no - ' + opts.immediate.reason})`);
  const items = products.slice(0, 3).map((p) => ({ productId: p.id, quantity: 2 }));
  const { quote } = await call('POST', '/orders/quote', { items, deliveryType: 'REGULAR' }, t); ok(`quote total ₹${quote.total}`);
  const day = opts.regular.days.find((d) => d.available);
  const slot = day.slots.find((s) => s.available);
  const { order } = await call('POST', '/orders', {
    items, deliveryType: 'REGULAR', deliveryDate: day.date, slotId: slot.id, paymentPreference: 'UPI', expectedTotal: quote.total,
  }, t);
  ok(`order placed ${order.orderNo} for ${day.date} ${slot.label}`);
  const { orders } = await call('GET', '/orders', null, t); ok(`order history ${orders.length}`);

  const admin = await call('POST', '/admin/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  const a = admin.token; ok('admin login');
  const dash = await call('GET', '/admin/dashboard', null, a); ok(`dashboard: ${JSON.stringify(dash.stats)}`);
  const notes = await call('GET', '/admin/notifications', null, a); ok(`admin notifications unread ${notes.unread}`);
  for (const s of ['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
    await call('PATCH', `/admin/orders/${order.id}/status`, { status: s }, a);
  }
  ok('status flow to DELIVERED');
  const paid = await call('PATCH', `/admin/orders/${order.id}/payment`, { paymentStatus: 'PAID', paymentMethod: 'UPI', reference: 'UPI123' }, a);
  ok(`payment ${paid.order.paymentStatus} via ${paid.order.paymentMethod}`);

  const stockOf = async (id) => (await call('GET', `/products/${id}`)).product.stock;
  const s0 = await stockOf(items[0].productId);
  const { order: o2 } = await call('POST', '/orders', { items: items.slice(0, 1), deliveryType: 'REGULAR', deliveryDate: day.date, slotId: slot.id }, t);
  const s1 = await stockOf(items[0].productId);
  if (s1 !== s0 - items[0].quantity) throw new Error(`stock not reserved: ${s0} -> ${s1}`);
  await call('POST', `/orders/${o2.id}/cancel`, { reason: 'Changed mind' }, t);
  const s2 = await stockOf(items[0].productId);
  if (s2 !== s0) throw new Error(`stock not restored on cancel: ${s0} -> ${s2}`);
  ok(`order reserves stock (${s0} -> ${s1}) and cancel restores it (${s2})`);

  // Admin lists that were rewritten for speed
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const todays = await call('GET', `/admin/orders?from=${today}&to=${today}&search=${mobile}`, null, a);
  if (todays.total < 2) throw new Error('date-filtered order list missed today\'s orders');
  await call('GET', '/admin/orders?from=not-a-date&to=2026-99-99', null, a);
  ok(`order list date filter (${todays.total} today), bad dates ignored`);
  const cust = (await call('GET', `/admin/customers?search=${mobile}`, null, a)).customers[0];
  if (!cust || cust.orderCount < 2) throw new Error('customer order stats missing: ' + JSON.stringify(cust));
  const detail = await call('GET', `/admin/customers/${cust.id}`, null, a);
  if (detail.orders.length !== cust.orderCount) throw new Error('customer detail order count mismatch');
  const off = await call('PATCH', `/admin/customers/${cust.id}`, { isActive: false }, a);
  const on = await call('PATCH', `/admin/customers/${cust.id}`, { isActive: true }, a);
  if (off.customer.isActive !== false || on.customer.isActive !== true) throw new Error('customer enable/disable failed');
  ok(`customer stats (${cust.orderCount} orders), detail, disable/enable`);
  const adminCats = (await call('GET', '/admin/categories', null, a)).categories;
  const pubCats = (await call('GET', '/categories')).categories;
  if (!adminCats.length || !pubCats.every((c) => typeof c.productCount === 'number')) throw new Error('category counts missing');
  ok(`category product counts (${pubCats.length} public, ${adminCats.length} admin)`);

  // Cached data must refresh as soon as the admin changes it
  const catName = 'Smoke Cat ' + Date.now();
  const { category } = await call('POST', '/admin/categories', { name: catName, emoji: '🧪' }, a);
  if (!(await call('GET', '/categories')).categories.some((c) => c.id === category.id)) throw new Error('new category not visible (stale cache)');
  await call('DELETE', `/admin/categories/${category.id}`, null, a);
  if ((await call('GET', '/categories')).categories.some((c) => c.id === category.id)) throw new Error('deleted category still visible (stale cache)');
  const { offer } = await call('POST', '/admin/offers', { title: 'Smoke offer', isActive: true }, a);
  if (!(await call('GET', '/offers')).offers.some((o) => o.id === offer.id)) throw new Error('new offer not visible (stale cache)');
  await call('DELETE', `/admin/offers/${offer.id}`, null, a);
  if ((await call('GET', '/offers')).offers.some((o) => o.id === offer.id)) throw new Error('deleted offer still visible (stale cache)');
  const oldName = (await call('GET', '/store')).name;
  const saved = await call('PUT', '/admin/settings', { store_name: 'Smoke Store' }, a);
  if (saved.settings.store_name !== 'Smoke Store' || (await call('GET', '/store')).name !== 'Smoke Store') throw new Error('settings change not visible (stale cache)');
  await call('PUT', '/admin/settings', { store_name: oldName }, a);
  ok('cache refreshes after admin edits (categories, offers, settings)');

  const sales = await call('GET', '/admin/reports/sales?period=daily', null, a); ok(`sales report ${sales.series.length} rows, gross ₹${sales.summary.gross_sales}`);
  for (const p of ['weekly', 'monthly']) await call('GET', `/admin/reports/sales?period=${p}`, null, a);
  const ranged = await call('GET', `/admin/reports/sales?from=${today}&to=${today}`, null, a);
  if (ranged.summary.orders < 2 || !ranged.topProducts.length || !ranged.byCategory.length) throw new Error('sales report for today is missing orders');
  await call('GET', '/admin/reports/sales?from=bad&to=worse', null, a);
  ok(`weekly/monthly/date-range sales (${ranged.summary.orders} orders today, top ${ranged.topProducts[0].name})`);
  const inv = await call('GET', '/admin/reports/inventory', null, a); ok(`inventory report value ₹${inv.summary.stockValue}`);
  const before = await stockOf(products[0].id);
  const adj = await call('POST', `/admin/inventory/${products[0].id}/adjust`, { mode: 'add', quantity: 5, note: 'smoke' }, a);
  if (adj.product.stock !== before + 5 || (await stockOf(products[0].id)) !== before + 5) throw new Error('restock not applied');
  ok(`restock ${before} -> ${adj.product.stock}`);
  const del = await call('DELETE', '/auth/me', { password: 'secret123' }, t); ok('account deletion');
  try { await call('POST', '/auth/login', { mobile, password: 'secret123' }); throw new Error('deleted user could still log in'); } catch (e) { if (!/401/.test(e.message)) throw e; } ok('deleted account cannot log in');
  console.log('\nAll smoke checks passed.');
})().catch((e) => { console.error('\n✖', e.message); process.exit(1); });
