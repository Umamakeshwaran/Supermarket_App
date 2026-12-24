// End-to-end smoke test against a running API: node scripts/smoke-test.js [baseUrl]
const BASE = (process.argv[2] || process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@freshmart.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@123';

async function call(method, path, body, token, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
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
  // Offer announcements: only when asked, newest first, scoped to the branch, gone when switched off
  const latest = async (branch) => (await call('GET', `/offers/announcement?branch=${branch}`)).offer;
  const quiet = await call('POST', '/admin/offers', { title: 'Quiet offer', isActive: true }, a);
  if (quiet.notified || (await latest(1))?.id === quiet.offer.id) throw new Error('offer announced without being asked');
  const loud = await call('PUT', `/admin/offers/${quiet.offer.id}`, { title: 'Loud offer', isActive: true, categoryId: pubCats[0].id, notify: true }, a);
  const shown = await latest(1);
  if (!loud.notified || shown?.id !== quiet.offer.id || shown.categoryId !== pubCats[0].id || !shown.notifiedAt) throw new Error('offer not announced after update');
  let again = 0;
  try { await call('POST', `/admin/offers/${quiet.offer.id}/notify`, {}, a); } catch { again = 1; }
  if (!again) throw new Error('same offer sent twice within a minute');
  const local = await call('POST', '/admin/offers', { title: 'Branch 2 offer', isActive: true, branchId: 2, notify: true }, a);
  if ((await latest(2))?.id !== local.offer.id || (await latest(1))?.id !== quiet.offer.id) throw new Error('branch offer shown at the wrong branch');
  const hidden = await call('PUT', `/admin/offers/${local.offer.id}`, { title: 'Branch 2 offer', isActive: false, branchId: 2, notify: true }, a);
  if (hidden.notified || (await latest(2))?.id === local.offer.id) throw new Error('inactive offer still announced');
  for (const id of [quiet.offer.id, local.offer.id]) await call('DELETE', `/admin/offers/${id}`, null, a);
  ok(`offer announcements (all: ${loud.notified.customers} customers, branch 2: ${local.notified.customers})`);
  const oldName = (await call('GET', '/store')).name;
  const saved = await call('PUT', '/admin/settings', { store_name: 'Smoke Store' }, a);
  if (saved.settings.store_name !== 'Smoke Store' || (await call('GET', '/store')).name !== 'Smoke Store') throw new Error('settings change not visible (stale cache)');
  await call('PUT', '/admin/settings', { store_name: oldName }, a);
  ok('cache refreshes after admin edits (categories, offers, settings)');
  const homeMin = (await call('GET', '/store')).returnHomeMinutes;
  if (!(homeMin >= 1)) throw new Error('return-to-Home minutes missing from /store');
  await call('PUT', '/admin/settings', { return_home_minutes: '2' }, a);
  if ((await call('GET', '/store')).returnHomeMinutes !== 2) throw new Error('return-to-Home minutes not updated');
  for (const bad of ['0', '121', '2.5', 'abc', '']) {
    let status = '';
    try { await call('PUT', '/admin/settings', { return_home_minutes: bad }, a); } catch (e) { status = e.message; }
    if (!/400/.test(status)) throw new Error(`return-to-Home minutes accepted "${bad}"`);
  }
  await call('PUT', '/admin/settings', { return_home_minutes: homeMin }, a);
  const few = (await call('GET', '/products?inStock=true&limit=3')).products;
  if (few.length !== 3 || few.some((x) => x.stock <= 0)) throw new Error('in-stock product limit wrong');
  ok('return-to-Home setting (1-120 minutes) and in-stock Home products');

  const sales = await call('GET', '/admin/reports/sales?period=daily', null, a); ok(`sales report ${sales.series.length} rows, gross ₹${sales.summary.gross_sales}`);
  for (const p of ['weekly', 'monthly']) await call('GET', `/admin/reports/sales?period=${p}`, null, a);
  const ranged = await call('GET', `/admin/reports/sales?from=${today}&to=${today}`, null, a);
  if (ranged.summary.orders < 2 || !ranged.topProducts.length || !ranged.byCategory.length) throw new Error('sales report for today is missing orders');
  await call('GET', '/admin/reports/sales?from=bad&to=worse', null, a);
  ok(`weekly/monthly/date-range sales (${ranged.summary.orders} orders today, top ${ranged.topProducts[0].name})`);
  const inv = await call('GET', '/admin/reports/inventory', null, a); ok(`inventory report value ₹${inv.summary.stockValue}`);
  const firstBranch = (await call('GET', '/store')).branch; // the branch requests use when none is chosen
  const before = await stockOf(products[0].id);
  const adj = await call('POST', `/admin/inventory/${products[0].id}/adjust`, { mode: 'add', quantity: 5, note: 'smoke', branchId: firstBranch.id }, a);
  if (adj.product.stock !== before + 5 || (await stockOf(products[0].id)) !== before + 5) throw new Error('restock not applied');
  ok(`restock ${before} -> ${adj.product.stock}`);

  // ---------- Branches ----------
  const near = await call('GET', '/branches?lat=12.98&lng=80.22');
  if (near.branches.length < 2 || !near.recommendedId) throw new Error('branch list / nearest branch missing');
  const A = firstBranch.id;
  const B = near.branches.find((b) => b.id !== A).id;
  ok(`${near.branches.length} branches, nearest to Velachery is #${near.recommendedId} (${near.reason})`);
  const hB = { 'X-Branch-Id': String(B) };
  const hA = { 'X-Branch-Id': String(A) };
  const me = await call('PUT', '/auth/me/branch', { branchId: B, lat: 12.98, lng: 80.22 }, t);
  if (me.user.branchId !== B || !me.user.branchName) throw new Error('branch switch not saved');
  ok(`customer switched to ${me.user.branchName}`);
  const pid = products[1].id;
  const atA = (await call('GET', `/products/${pid}`, null, null, hA)).product.stock;
  const atB = (await call('GET', `/products/${pid}`, null, null, hB)).product.stock;
  const bOptions = await call('GET', '/delivery/options', null, null, hB);
  const bDay = bOptions.regular.days.find((d) => d.available);
  const bSlot = bDay.slots.find((x) => x.available);
  const bOrder = (await call('POST', '/orders', { items: [{ productId: pid, quantity: 1 }], deliveryType: 'REGULAR', deliveryDate: bDay.date, slotId: bSlot.id, paymentPreference: 'COD' }, t, hB)).order;
  if (bOrder.branchId !== B || !bOrder.branch || !bOrder.branch.name) throw new Error('order not tied to the branch');
  const afterA = (await call('GET', `/products/${pid}`, null, null, hA)).product.stock;
  const afterB = (await call('GET', `/products/${pid}`, null, null, hB)).product.stock;
  if (afterB !== atB - 1 || afterA !== atA) throw new Error(`branch stock wrong: A ${atA}->${afterA}, B ${atB}->${afterB}`);
  const alert = (await call('GET', `/admin/notifications?branch=${B}`, null, a)).notifications.find((n) => n.order_id === bOrder.id);
  if (!alert || !alert.title.includes(bOrder.branch.name)) throw new Error('new-order alert has no branch name');
  ok(`order ${bOrder.orderNo} at ${bOrder.branch.name}: only that branch's stock moved (${atB} -> ${afterB}); alert names the branch`);

  // A product sold at one branch only.
  const only = (await call('POST', '/admin/products', {
    name: 'Smoke Branch Item', price: 50, unit: '1 pc', categoryId: categories[0].id,
    branches: [
      { branchId: A, isAvailable: false, price: 50, stock: 0 },
      { branchId: B, isAvailable: true, price: 45, mrp: 50, stock: 7 },
    ],
  }, a)).product;
  const seenB = (await call('GET', `/products/${only.id}`, null, null, hB)).product;
  let hiddenAtA = false;
  try { await call('GET', `/products/${only.id}`, null, null, hA); } catch (e) { hiddenAtA = /404/.test(e.message); }
  if (seenB.price !== 45 || seenB.stock !== 7 || !hiddenAtA) throw new Error('branch-only product shown wrongly');
  ok('product assigned to one branch: own price/stock there, hidden at the other');

  // Barcodes: text with leading zeros, duplicate warning, search, admin only.
  const bc = '00' + String(Date.now()).slice(-10) + '7'; // 13 digits
  const base = { name: 'Smoke Branch Item', price: 50, unit: '1 pc', categoryId: categories[0].id };
  const putBc = (id, body) => call('PUT', `/admin/products/${id}`, { ...base, ...body }, a);
  if ((await putBc(only.id, { barcode: ` ${bc.slice(0, 1)} ${bc.slice(1)} ` })).product.barcode !== bc) throw new Error('barcode not saved as typed');
  if ((await putBc(only.id, {})).product.barcode !== bc) throw new Error('older client wiped the barcode');
  const status = async (fn) => { try { await fn(); return 200; } catch (e) { return Number(/-> (\d+)/.exec(e.message)?.[1]); } };
  if ((await status(() => putBc(only.id, { barcode: 123 }))) !== 400) throw new Error('numeric barcode accepted');
  const twin = { ...base, name: 'Smoke Twin', barcode: bc };
  if ((await status(() => call('POST', '/admin/products', twin, a))) !== 409) throw new Error('duplicate barcode not flagged');
  if ((await status(() => call('POST', '/admin/products', { ...twin, barcode: bc.slice(1) }, a))) !== 409) throw new Error('UPC form of the same barcode not flagged');
  const dup = (path) => call('GET', `/admin/products/barcode-check?barcode=${bc}${path}`, null, a);
  if ((await dup('')).duplicates[0]?.id !== only.id || (await dup(`&except=${only.id}`)).duplicates.length) throw new Error('barcode check wrong');
  const twinSaved = (await call('POST', '/admin/products', { ...twin, allowDuplicateBarcode: true }, a)).product;
  await putBc(twinSaved.id, { name: 'Smoke Twin', barcode: bc, price: 51 }); // unchanged barcode: no second warning
  await call('DELETE', `/admin/products/${twinSaved.id}`, null, a);
  const byBc = (await call('GET', `/admin/products?search=${bc}`, null, a)).products;
  const invBc = (await call('GET', `/admin/inventory?search=${bc}`, null, a)).items;
  if (byBc.length !== 1 || byBc[0].id !== only.id || !invBc.length || invBc.some((i) => i.barcode !== bc)) throw new Error('barcode search wrong');
  if ('barcode' in (await call('GET', `/products/${only.id}`, null, null, hB)).product) throw new Error('barcode shown to customers');
  ok(`barcode ${bc}: leading zeros kept, duplicates flagged, found in products and inventory`);

  // Branch manager limited to their branch.
  const mgrEmail = `mgr${Date.now()}@smoke.local`;
  const staff = (await call('POST', '/admin/staff', { name: 'Smoke Manager', email: mgrEmail, role: 'BRANCH_MANAGER', branchId: B, password: 'Manager@123' }, a)).staff;
  const m = (await call('POST', '/admin/login', { email: mgrEmail, password: 'Manager@123' })).token;
  const mOrders = (await call('GET', '/admin/orders?branch=' + A, null, m)).orders;
  if (!mOrders.length || mOrders.some((o) => o.branchId !== B)) throw new Error('manager sees other branches\' orders');
  const aOrder = (await call('GET', `/admin/orders?branch=${A}`, null, a)).orders[0];
  const refused = async (fn) => { try { await fn(); return false; } catch (e) { return /403/.test(e.message); } };
  if (!(await refused(() => call('GET', `/admin/orders/${aOrder.id}`, null, m)))) throw new Error('manager opened another branch\'s order');
  const mAdj = await call('POST', `/admin/inventory/${pid}/adjust`, { mode: 'add', quantity: 2 }, m);
  if (mAdj.product.branchId !== B) throw new Error('manager adjusted the wrong branch');
  if (!(await refused(() => call('PUT', '/admin/settings', { store_name: 'x' }, m)))) throw new Error('manager changed store settings');
  if (!(await refused(() => call('PUT', `/admin/products/${pid}/branches/${A}`, { price: 1, stock: 1 }, m)))) throw new Error('manager edited another branch');
  const mDash = await call('GET', '/admin/dashboard', null, m);
  if (mDash.branchId !== B) throw new Error('manager dashboard not limited to the branch');
  ok('branch manager sees and changes only their own branch');

  // Delivery area: a branch refuses PIN codes it does not deliver to.
  const bInfo = (await call('GET', `/admin/branches/${B}`, null, a)).branch;
  await call('PUT', `/admin/branches/${B}`, { deliveryPincodes: '600099' }, a);
  let refusedArea = false;
  try {
    await call('POST', '/orders', { items: [{ productId: pid, quantity: 1 }], deliveryType: 'REGULAR', deliveryDate: bDay.date, slotId: bSlot.id }, t, hB);
  } catch (e) { refusedArea = /409/.test(e.message) && /PIN code/.test(e.message); }
  await call('PUT', `/admin/branches/${B}`, { deliveryPincodes: bInfo.deliveryPincodes }, a);
  if (!refusedArea) throw new Error('order accepted outside the branch delivery area');
  ok('branch delivery area enforced at checkout');

  // Branch create / delete and consolidated reports.
  const nb = (await call('POST', '/admin/branches', { name: 'Smoke Branch', address: '1 Test Rd', city: 'Chennai', pincode: '600001', copyFromBranchId: A }, a)).branch;
  if (!nb.counts.products) throw new Error('new branch has no products');
  await call('DELETE', `/admin/branches/${nb.id}`, null, a);
  const rep = await call('GET', '/admin/reports/sales', null, a);
  const allDash = await call('GET', '/admin/dashboard', null, a);
  if (rep.byBranch.length < 2 || allDash.byBranch.length < 2) throw new Error('consolidated branch figures missing');
  ok(`branch created (${nb.counts.products} products copied) and removed; consolidated reports for ${rep.byBranch.length} branches`);
  // Branch management: unique ID, Google Maps link, Active / Temporarily closed / Inactive.
  const nb2 = (await call('POST', '/admin/branches', { name: 'Smoke Status Branch', address: '2 Test Rd', city: 'Chennai', pincode: '600002',
    mapsUrl: 'https://www.google.com/maps/place/Test/@13.0500,80.2500,17z' }, a)).branch;
  if (!/^BR\d{3}$/.test(nb2.code) || nb2.lat !== 13.05 || nb2.lng !== 80.25 || nb2.status !== 'ACTIVE') throw new Error('branch ID / map link coordinates not set: ' + JSON.stringify([nb2.code, nb2.lat, nb2.lng]));
  const bRow = (await call('GET', `/admin/branches/${B}`, null, a)).branch;
  let dupRefused = false;
  try { await call('PUT', `/admin/branches/${nb2.id}`, { code: bRow.code }, a); } catch (e) { dupRefused = /409/.test(e.message); }
  if (!dupRefused) throw new Error('duplicate branch ID accepted');
  ok(`new branch gets ID ${nb2.code}, coordinates from its Google Maps link; duplicate IDs refused`);

  // Manager marks their branch temporarily closed: visible, not suggested, no delivery, no orders.
  await call('PUT', `/admin/branches/${B}`, { status: 'TEMP_CLOSED', statusNote: 'Stock-taking today' }, m);
  const pub = await call('GET', `/branches?lat=${bRow.lat}&lng=${bRow.lng}`);
  const pubB = pub.branches.find((x) => x.id === B);
  if (!pubB || pubB.orderable || pubB.statusNote !== 'Stock-taking today' || pub.recommendedId === B) throw new Error('temporarily closed branch shown/suggested wrongly');
  const closedOpts = await call('GET', '/delivery/options', null, t, hB);
  if (closedOpts.immediate.available || closedOpts.regular.enabled) throw new Error('closed branch still offers delivery');
  let closedRefused = false;
  try { await call('POST', '/orders', { items: [{ productId: pid, quantity: 1 }], deliveryType: 'IMMEDIATE' }, t, hB); } catch (e) { closedRefused = /409/.test(e.message) && /temporarily closed/.test(e.message); }
  if (!closedRefused) throw new Error('order accepted at a temporarily closed branch');
  if (!(await refused(() => call('PUT', `/admin/branches/${B}`, { status: 'INACTIVE' }, m)))) throw new Error('manager made the branch inactive');
  await call('PUT', `/admin/branches/${B}`, { status: 'ACTIVE' }, m);
  ok('temporarily closed: listed with its message, not suggested, no delivery or orders; manager can reopen but not deactivate');

  // Inactive: hidden from customers, order history and reports kept.
  await call('PUT', `/admin/branches/${B}`, { status: 'INACTIVE' }, a);
  const pub2 = await call('GET', '/branches');
  let hidden404 = false;
  try { await call('GET', `/branches/${B}`); } catch (e) { hidden404 = /404/.test(e.message); }
  const histOrder = (await call('GET', '/orders', null, t)).orders.find((o) => o.id === bOrder.id);
  const brRep = await call('GET', '/admin/reports/branches', null, a);
  const repB = brRep.branches.find((x) => x.branchId === B);
  if (pub2.branches.some((x) => x.id === B) || !hidden404) throw new Error('inactive branch still shown to customers');
  if (!histOrder || histOrder.branchName !== bRow.name) throw new Error('order history lost the inactive branch');
  if (!repB || repB.status !== 'INACTIVE' || repB.orders < 1) throw new Error('inactive branch missing from reports');
  await call('PUT', `/admin/branches/${B}`, { status: 'ACTIVE' }, a);
  ok('inactive: hidden from customers, order history and reports kept');

  // Branch report totals, CSV and invoice details.
  const sumOrders = brRep.branches.reduce((n, r) => n + r.orders, 0);
  if (brRep.total.orders !== sumOrders || !('cashCollected' in brRep.total) || !('avgDeliveryMinutes' in brRep.total)) throw new Error('branch report totals wrong');
  const csv = await (await fetch(BASE + '/admin/reports/branches?format=csv', { headers: { Authorization: `Bearer ${a}` } })).text();
  if (!/All branches/.test(csv) || !/branchCode/.test(csv)) throw new Error('branch report CSV missing');
  const mRep = await call('GET', '/admin/reports/branches', null, m);
  if (mRep.branches.length !== 1 || mRep.branches[0].branchId !== B) throw new Error('manager report not limited to the branch');
  const invOrder = (await call('GET', `/orders/${bOrder.id}`, null, t)).order;
  if (!invOrder.branch?.code || !invOrder.branch?.mapsUrl) throw new Error('order lacks branch details for the invoice');
  await call('DELETE', `/admin/branches/${nb2.id}`, null, a);
  ok(`branch report: ${brRep.branches.length} branches, totals match, CSV; managers see their branch; invoices carry branch ID and map link`);

  // Inventory Sync: Excel upload -> comparison -> confirm.
  {
    const XLSX = require('xlsx');
    const stamp = String(Date.now()).slice(-9);
    const names = (await call('GET', '/admin/branches', null, a)).branches.filter((x) => x.status !== 'INACTIVE').slice(0, 2);
    const [b1, b2] = names;
    const mk = async (n, code) => (await call('POST', '/admin/products', { name: `Sync ${n} ${stamp}`, price: 77, unit: '1 kg', stock: 20, barcode: code }, a)).product;
    const p1 = await mk('Rice', `00${stamp}1`);
    const p2 = await mk('Sugar', `00${stamp}2`);
    const upload = async (rows, token = a, name = 'stock.xlsx', type = 'xlsx') => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
      const fd = new FormData();
      fd.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: type })]), name);
      const res = await fetch(BASE + '/admin/inventory/sync/preview', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      return { status: res.status, ...(await res.json()) };
    };
    const at = async (id, br) => (await call('GET', `/products/${id}`, null, null, { 'X-Branch-Id': String(br) })).product;
    const H = ['Branch Name', 'Barcode', 'Product Name', 'Quantity'];
    const v0 = (await call('GET', '/stock/version', null, null, { 'X-Branch-Id': String(b1.id) })).version;
    const pv = await upload([H,
      [b1.name, p1.barcode, p1.name, 25],              // 2 update
      [b2.name.toUpperCase() + ' ', p1.barcode, p1.name, 18], // 3 update, name in capitals
      [b1.name, p2.barcode, p2.name, 0],               // 4 out of stock
      [b1.name, '999' + stamp, 'Ghost', 5],            // 5 unknown barcode
      ['Nowhere', p1.barcode, p1.name, 5],             // 6 unknown branch
      [b2.name, p2.barcode, p2.name, 3],               // 7 and 8 duplicates
      [b2.name, p2.barcode, p2.name, 4],
      [b1.name, '', 'No code', 5],                     // 9 missing barcode
      [b1.name, Number(p1.barcode), p1.name, 5],       // 10 leading zeros lost
      [],
      [b1.name, p1.barcode + '7', 'x', -2],            // 12 negative
      [b1.name, p1.barcode + '8', 'x', 2.5],           // 13 fraction
      [b1.name, p1.barcode + '9', 'x', 'ten'],         // 14 text
      [b1.name, p1.barcode + '6', 'x', null],          // 15 missing quantity
    ]);
    const row = (n) => pv.rows.find((r) => r.row === n);
    const has = (n, re) => row(n).action === 'REVIEW' && re.test(row(n).problems.join('|'));
    const sm = pv.summary;
    if (pv.status !== 201 || sm.total !== 13 || sm.valid !== 3 || sm.invalid !== 10 || sm.toUpdate !== 3 || sm.outOfStock !== 1) throw new Error('sync preview counts wrong: ' + JSON.stringify(sm));
    if (row(2).action !== 'UPDATE' || row(2).current !== 20 || row(3).action !== 'UPDATE' || row(4).action !== 'OUT_OF_STOCK') throw new Error('sync preview actions wrong');
    if (!has(5, /Barcode not found/) || !has(6, /Branch not found/) || !has(7, /Duplicate of row 8/) || !has(8, /Duplicate of row 7/) || !has(9, /Barcode is missing/)
      || !has(10, /Did you mean 00/) || !has(12, /negative/) || !has(13, /whole number/) || !has(14, /not a number/) || !has(15, /Quantity is missing/)) throw new Error('sync problems wrong: ' + JSON.stringify(pv.rows));
    if ((await at(p1.id, b1.id)).stock !== 20) throw new Error('preview changed the stock');
    const done = (await call('POST', `/admin/inventory/sync/${pv.sync.id}/confirm`, {}, a)).sync;
    if (done.status !== 'PARTIAL' || done.updatedRows !== 3 || done.failedRows !== 10) throw new Error('sync result wrong: ' + JSON.stringify(done));
    const [x1, x2, y1, y2] = [await at(p1.id, b1.id), await at(p1.id, b2.id), await at(p2.id, b1.id), await at(p2.id, b2.id)];
    if (x1.stock !== 25 || x2.stock !== 18 || y1.stock !== 0 || y1.stockStatus !== 'OUT_OF_STOCK' || y2.stock !== 20) throw new Error('stock after sync wrong');
    if (x1.name !== p1.name || x1.price !== 77) throw new Error('sync changed product details');
    if ((await call('GET', '/stock/version', null, null, { 'X-Branch-Id': String(b1.id) })).version === v0) throw new Error('apps not told about the sync');
    let twice = false;
    try { await call('POST', `/admin/inventory/sync/${pv.sync.id}/confirm`, {}, a); } catch (e) { twice = /409/.test(e.message); }
    if (!twice) throw new Error('the same upload was synced twice');
    const hist = await call('GET', '/admin/inventory/sync', null, a);
    if (hist.syncs[0].id !== pv.sync.id || hist.syncs[0].fileName !== 'stock.xlsx' || !hist.syncs[0].adminName || hist.lastSync.id !== pv.sync.id) throw new Error('sync history wrong');
    if ((await call('GET', '/admin/dashboard', null, a)).lastSync?.id !== pv.sync.id) throw new Error('dashboard lacks the last sync');
    const file = async (path) => { const r = await fetch(BASE + path, { headers: { Authorization: `Bearer ${a}` } }); return XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(await r.arrayBuffer())).Sheets[path.includes('errors') ? 'Rows to review' : 'Inventory'], { raw: false }); };
    const errs = await file(`/admin/inventory/sync/${pv.sync.id}/errors`);
    if (errs.length !== 10 || !errs.every((r) => r.Problem)) throw new Error('error report wrong');
    const tpl = await file('/admin/inventory/sync/template');
    if (!tpl.some((r) => r.Barcode === p1.barcode && r['Branch Name'] === b1.name)) throw new Error('template lacks the products');
    ok('inventory sync: preview flags bad rows, confirm replaces stock per branch, history, error report and template');

    const csv = await upload([H, [b1.name, p1.barcode, p1.name, 7]], a, 'stock.csv', 'csv');
    if (csv.summary?.valid !== 1) throw new Error('CSV lost the leading zeros: ' + JSON.stringify(csv));
    const newer = await upload([H, [b1.name, p1.barcode, p1.name, 9]]);
    let stale = false;
    try { await call('POST', `/admin/inventory/sync/${csv.sync.id}/confirm`, {}, a); } catch (e) { stale = /409/.test(e.message); }
    await call('POST', `/admin/inventory/sync/${newer.sync.id}/confirm`, {}, a);
    if (!stale || (await at(p1.id, b1.id)).stock !== 9) throw new Error('an older upload could still be synced');
    const noCols = await upload([['A', 'B'], [1, 2]]);
    const mgr = await upload([H, [b1.name, p1.barcode, p1.name, 1]], m);
    if (noCols.status !== 400 || mgr.status !== 403) throw new Error(`bad file ${noCols.status}, manager ${mgr.status}`);
    // The customer's order is checked against the synced stock.
    let over = false;
    try { await call('POST', '/orders', { items: [{ productId: p1.id, quantity: 10 }], deliveryType: 'REGULAR', deliveryDate: day.date, slotId: slot.id }, t, { 'X-Branch-Id': String(b1.id) }); } catch (e) { over = /409/.test(e.message) && /Only 9/.test(e.message); }
    if (!over) throw new Error('order above the synced stock accepted');
    // Any number of extra columns, any order: only the four required ones are read.
    {
      const wide = Array.from({ length: 300 }, (_, i) => `Extra ${i + 1}`);
      const head = ['Stock', 'Item', 'Store', 'Qty', ...wide, 'QUANTITY', 'Old Quantity', 'Product_Name', 'MRP', 'branch name ', 'Barcode'];
      const wideRow = [999, 'Wrong item', 'Wrong store', 888, ...wide.map(() => 7), 14, 777, p1.name, 5, b1.name, p1.barcode];
      const w = await upload([['Stock report'], [], head, wideRow]);
      const only = w.rows?.[0];
      if (w.status !== 201 || w.summary.valid !== 1 || only.quantity !== 14 || only.branchName !== b1.name || only.note) throw new Error('extra columns confused the sync: ' + JSON.stringify(w).slice(0, 300));
      const without = await upload([['Branch Name', 'Barcode', 'Product Name', 'Stock'], [b1.name, p1.barcode, p1.name, 5]]);
      const twoQty = await upload([['Branch Name', 'Barcode', 'Product Name', 'Quantity', 'Quantity'], [b1.name, p1.barcode, p1.name, 5, 6]]);
      if (without.status !== 400 || !/Missing column: Quantity/.test(without.error) || twoQty.status !== 400 || !/More than one column/.test(twoQty.error)) throw new Error('unclear columns accepted');
      ok('inventory sync: four columns found among 300+ in any order, similar names ignored, unclear ones refused');
    }
    for (const p of [p1, p2]) await call('DELETE', `/admin/products/${p.id}`, null, a);
    ok('inventory sync: CSV keeps leading zeros, older uploads refused, wrong files and managers refused, orders above stock refused');
  }

  // Live delivery tracking: assign, start, follow, nearby, deliver, stop sharing.
  {
    const code = async (fn) => { try { await fn(); return 200; } catch (e) { return Number((/-> (\d{3})/.exec(e.message) || [])[1]); } };
    const place = async () => (await call('POST', '/orders', { items: [{ productId: pid, quantity: 1 }], deliveryType: 'REGULAR', deliveryDate: bDay.date, slotId: bSlot.id, paymentPreference: 'UPI' }, t, hB)).order;
    const door = { lat: 12.9, lng: 80.2 };
    await call('PUT', '/auth/me/pin', { pin: door }, t);
    const o1 = await place();
    const o2 = await place();
    if (o1.pin?.lat !== door.lat) throw new Error('door not saved on the order');
    const mail = `smoke-dp-${Date.now()}@test.local`;
    const mkStaff = (over) => call('POST', '/admin/staff', { name: 'Smoke Rider', email: mail, role: 'DELIVERY_PARTNER', branchId: B, phone: '98765 43210'.replace(' ', ''), password: 'Rider@1234', ...over }, a);
    if ((await code(() => mkStaff({ branchId: null }))) !== 400) throw new Error('partner without a branch accepted');
    const rider = (await mkStaff()).staff;
    const other = (await mkStaff({ email: 'x' + mail, branchId: A })).staff;
    const d = (await call('POST', '/admin/login', { email: mail, password: 'Rider@1234' })).token;
    // A partner's login opens nothing but their own deliveries.
    for (const [mth, path, body] of [['GET', '/admin/dashboard'], ['GET', '/admin/orders'], ['GET', `/admin/orders/${o1.id}`], ['GET', '/admin/staff'], ['GET', '/admin/customers'], ['GET', '/admin/settings'],
      ['GET', '/admin/notifications'], ['GET', '/admin/reports/sales'], ['GET', '/admin/delivery/live'], ['GET', '/admin/branches'], ['GET', '/admin/inventory/sync'], ['PUT', '/admin/settings', {}],
      ['PATCH', `/admin/orders/${o1.id}/status`, { status: 'CANCELLED' }], ['PATCH', `/admin/orders/${o1.id}/partner`, { partnerId: rider.id }]]) {
      if ((await code(() => call(mth, path, body, d))) !== 403) throw new Error(`delivery partner could use ${mth} ${path}`);
    }
    if ((await code(() => call('GET', '/admin/my-deliveries', null, m))) !== 403) throw new Error('manager has a delivery list');
    const list = () => call('GET', '/admin/my-deliveries', null, d);
    if ((await list()).deliveries.length) throw new Error('partner sees orders not given to them');
    if ((await code(() => call('POST', `/admin/my-deliveries/${o1.id}/start`, {}, d))) !== 404) throw new Error('partner started an order not given to them');
    const give = (id, partnerId, who = m) => call('PATCH', `/admin/orders/${id}/partner`, { partnerId }, who);
    if ((await code(() => give(o1.id, other.id))) !== 400) throw new Error('partner of another branch assigned');
    if ((await code(() => give(o1.id, staff.id))) !== 400) throw new Error('a manager was assigned as partner');
    const partners = (await call('GET', '/admin/delivery/partners', null, m)).partners;
    if (!partners.some((p) => p.id === rider.id) || partners.some((p) => p.id === other.id)) throw new Error('partner list wrong');
    if ((await give(o1.id, rider.id)).order.partnerName !== 'Smoke Rider') throw new Error('manager could not assign');
    await give(o2.id, rider.id, a);
    ok('delivery partner: assigned by manager and Super Admin, own branch only, no other admin access');

    const track = async (id = o1.id) => (await call('GET', `/orders/${id}/tracking`, null, t)).tracking;
    const at = (lat, lng, accuracy = 10) => call('POST', '/admin/my-deliveries/location', { lat, lng, accuracy }, d);
    if ((await code(() => call('POST', `/admin/my-deliveries/${o1.id}/start`, {}, d))) !== 409) throw new Error('unconfirmed order started');
    if ((await at(12.95, 80.2)).active !== 0 || (await track()).location) throw new Error('position kept without an active delivery');
    for (const id of [o1.id, o2.id]) await call('PATCH', `/admin/orders/${id}/status`, { status: 'PREPARING' }, m);
    await call('POST', `/admin/my-deliveries/${o1.id}/start`, {}, d);
    let k = await track();
    if (!k.active || k.location || k.etaMinutes !== null || k.partner.name !== 'Smoke Rider' || k.partner.phone !== '9876543210') throw new Error('tracking before the first position wrong: ' + JSON.stringify(k));
    if ((await at(12.95, 80.2)).active !== 1) throw new Error('sharing not active');
    k = await track();
    if (!k.live || k.location.lat !== 12.95 || Math.abs(k.distanceKm - 7.2) > 0.2 || k.etaMinutes < 20 || k.etaMinutes > 28 || k.nearby) throw new Error('distance or arrival time wrong: ' + JSON.stringify(k));
    if ((await track(o2.id)).location) throw new Error('position shown for an order that has not left yet');
    if (!(await at(13.5, 80.2, 2000)).ignored || (await track()).location.lat !== 12.95) throw new Error('rough position not ignored');
    const other2 = await call('POST', '/auth/register', { name: 'Smoke Stranger', mobile: '8' + mobile.slice(1), password: 'secret123', address: { line1: '9 Test Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' } });
    if ((await code(() => call('GET', `/orders/${o1.id}/tracking`, null, other2.token))) !== 404) throw new Error('another customer could follow the delivery');
    if ((await code(() => call('PUT', `/orders/${o1.id}/pin`, door, other2.token))) !== 404) throw new Error('another customer could move the door');
    await call('DELETE', '/auth/me', { password: 'secret123' }, other2.token);
    const live = (await call('GET', '/admin/delivery/live', null, m)).deliveries.find((x) => x.orderId === o1.id);
    if (!live || live.etaMinutes !== k.etaMinutes || live.branch.id !== B || !live.contactName) throw new Error('live deliveries wrong');
    if ((await call('GET', `/admin/delivery/live?branch=${A}`, null, a)).deliveries.some((x) => x.orderId === o1.id)) throw new Error('live deliveries of another branch');
    await at(12.902, 80.2);
    k = await track();
    if (!k.nearby || k.etaMinutes > 4) throw new Error('nearby wrong: ' + JSON.stringify(k));
    if ((await call('POST', `/admin/my-deliveries/${o1.id}/nearby`, {}, d)).sent) throw new Error('nearby told twice');
    ok('live tracking: position, distance and arrival time only while out for delivery, only for the customer and the branch; nearby told once');

    await call('POST', `/admin/my-deliveries/${o2.id}/start`, {}, d);
    if ((await code(() => call('DELETE', `/admin/staff/${rider.id}`, null, a))) !== 409) throw new Error('partner deleted with open deliveries');
    const fin = (await call('POST', `/admin/my-deliveries/${o1.id}/delivered`, { paymentMethod: 'UPI' }, d)).order;
    if (fin.status !== 'DELIVERED' || fin.paymentStatus !== 'PAID' || fin.paymentMethod !== 'UPI') throw new Error('delivery not completed with payment');
    k = await track();
    if (k.active || k.location || k.partner.phone || k.status !== 'DELIVERED') throw new Error('still shared after delivery');
    if ((await track(o2.id)).location?.lat !== 12.902) throw new Error('second delivery lost the position');
    await call('PATCH', `/admin/orders/${o2.id}/status`, { status: 'DELIVERED' }, m);
    if ((await at(12.9, 80.2)).active !== 0) throw new Error('app not told to stop sharing');
    const mineNow = await list();
    if (mineNow.deliveries.length || mineNow.delivered.length !== 2 || mineNow.delivered.some((x) => x.contactName)) throw new Error('finished deliveries wrong');
    for (const id of [rider.id, other.id]) await call('DELETE', `/admin/staff/${id}`, null, a);
    if ((await call('GET', `/orders/${o1.id}`, null, t)).order.partnerName !== 'Smoke Rider') throw new Error('partner name lost from history');
    await call('PUT', '/auth/me', { address: { line1: '77 Moved Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600002' } }, t);
    if ((await call('GET', '/auth/me', null, t)).user.pin) throw new Error('old door kept for a new address');
    ok('delivered: payment recorded, sharing stopped, open deliveries protect the partner login');
  }

  await call('DELETE', `/admin/staff/${staff.id}`, null, a);
  await call('DELETE', `/admin/products/${only.id}`, null, a);
  await call('POST', `/orders/${bOrder.id}/cancel`, { reason: 'smoke' }, t);
  const del = await call('DELETE', '/auth/me', { password: 'secret123' }, t); ok('account deletion');
  try { await call('POST', '/auth/login', { mobile, password: 'secret123' }); throw new Error('deleted user could still log in'); } catch (e) { if (!/401/.test(e.message)) throw e; } ok('deleted account cannot log in');
  console.log('\nAll smoke checks passed.');
})().catch((e) => { console.error('\n✖', e.message); process.exit(1); });
