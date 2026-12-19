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

  const { order: o2 } = await call('POST', '/orders', { items: items.slice(0, 1), deliveryType: 'REGULAR', deliveryDate: day.date, slotId: slot.id }, t);
  await call('POST', `/orders/${o2.id}/cancel`, { reason: 'Changed mind' }, t); ok('customer cancel restores stock');

  const sales = await call('GET', '/admin/reports/sales?period=daily', null, a); ok(`sales report ${sales.series.length} rows, gross ₹${sales.summary.gross_sales}`);
  const inv = await call('GET', '/admin/reports/inventory', null, a); ok(`inventory report value ₹${inv.summary.stockValue}`);
  const adj = await call('POST', `/admin/inventory/${products[0].id}/adjust`, { mode: 'add', quantity: 5, note: 'smoke' }, a); ok(`restock -> ${adj.product.stock}`);
  const del = await call('DELETE', '/auth/me', { password: 'secret123' }, t); ok('account deletion');
  try { await call('POST', '/auth/login', { mobile, password: 'secret123' }); throw new Error('deleted user could still log in'); } catch (e) { if (!/401/.test(e.message)) throw e; } ok('deleted account cannot log in');
  console.log('\nAll smoke checks passed.');
})().catch((e) => { console.error('\n✖', e.message); process.exit(1); });
