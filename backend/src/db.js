// SQLite database using Node's built-in driver (node:sqlite, Node >= 22.13).
// No native build step is needed, which keeps setup and deployment simple.
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
// WAL + NORMAL is crash-safe and avoids an fsync on every commit; keep more pages and temp tables in memory.
db.exec('PRAGMA synchronous = NORMAL; PRAGMA cache_size = -16000; PRAGMA temp_store = MEMORY;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  address_line1 TEXT NOT NULL,
  address_line2 TEXT,
  landmark TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pincode TEXT NOT NULL,
  dob TEXT,
  push_token TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  emoji TEXT,
  color TEXT,
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  price REAL NOT NULL,
  mrp REAL,
  unit TEXT NOT NULL DEFAULT '1 pc',
  stock INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 10,
  max_per_order INTEGER NOT NULL DEFAULT 10,
  image_url TEXT,
  emoji TEXT,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);

CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subtitle TEXT,
  badge TEXT,
  color TEXT,
  emoji TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS delivery_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  start_time TEXT NOT NULL,      -- HH:MM (IST)
  end_time TEXT NOT NULL,        -- HH:MM (IST)
  capacity INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS delivery_closed_dates (
  date TEXT PRIMARY KEY,         -- YYYY-MM-DD (IST)
  reason TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'PENDING',
  delivery_type TEXT NOT NULL,          -- IMMEDIATE | REGULAR
  delivery_date TEXT,                   -- YYYY-MM-DD (IST)
  slot_id INTEGER REFERENCES delivery_slots(id) ON DELETE SET NULL,
  slot_label TEXT,
  eta_minutes INTEGER,
  address_json TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_mobile TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  subtotal REAL NOT NULL,
  savings REAL NOT NULL DEFAULT 0,
  delivery_charge REAL NOT NULL,
  total REAL NOT NULL,
  payment_preference TEXT NOT NULL,     -- COD | UPI (chosen by customer, paid at delivery)
  payment_status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | PAID
  payment_method TEXT,                  -- COD | UPI (recorded by admin)
  payment_reference TEXT,
  paid_at TEXT,
  notes TEXT,
  cancel_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_created_report ON orders(created_at, status, total, payment_status, payment_method, delivery_charge, delivery_type);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  unit TEXT,
  image_url TEXT,
  emoji TEXT,
  price REAL NOT NULL,
  mrp REAL,
  quantity INTEGER NOT NULL,
  line_total REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_cover ON order_items(order_id, product_id, name, quantity, line_total);

CREATE TABLE IF NOT EXISTS order_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT,
  actor TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  change INTEGER NOT NULL,
  reason TEXT NOT NULL,                 -- ORDER | CANCEL | RESTOCK | ADJUST | INITIAL | SYNC
  reference TEXT,
  stock_after INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_mov_product_created ON stock_movements(product_id, created_at);

CREATE TABLE IF NOT EXISTS admin_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                   -- NEW_ORDER | LOW_STOCK | OUT_OF_STOCK | ORDER_CANCELLED | INVENTORY_SYNC
  title TEXT NOT NULL,
  body TEXT,
  order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Supermarket branches. Each has its own address, hours, delivery area and immediate-delivery setting.
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  area TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'Tamil Nadu',
  pincode TEXT NOT NULL,
  phone TEXT,
  lat REAL,
  lng REAL,
  open_time TEXT NOT NULL DEFAULT '07:00',
  close_time TEXT NOT NULL DEFAULT '22:00',
  delivery_pincodes TEXT NOT NULL DEFAULT '',  -- comma separated; empty = delivers to any PIN code
  delivery_radius_km REAL NOT NULL DEFAULT 10, -- used to suggest the nearest branch
  immediate_enabled INTEGER NOT NULL DEFAULT 1,
  immediate_eta_minutes INTEGER NOT NULL DEFAULT 45,
  regular_enabled INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Which products each branch sells, at what price, with how much stock.
CREATE TABLE IF NOT EXISTS branch_products (
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price REAL NOT NULL,
  mrp REAL,
  stock INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 10,
  is_available INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (branch_id, product_id)
);

-- Every Excel file uploaded on the Inventory Sync page.
CREATE TABLE IF NOT EXISTS inventory_syncs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT,
  admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  admin_name TEXT NOT NULL,
  status TEXT NOT NULL,                 -- PREVIEW | COMPLETED | PARTIAL (some rows failed) | FAILED | CANCELLED
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  updated_rows INTEGER NOT NULL DEFAULT 0,
  out_of_stock_rows INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  rows_json TEXT,                       -- checked rows waiting for the admin to confirm; emptied afterwards
  errors_json TEXT                      -- rows to review, for the error report
);
CREATE INDEX IF NOT EXISTS idx_inventory_syncs_done ON inventory_syncs(status, finished_at);
`;

db.exec(SCHEMA);

// Columns added after the first release: add them to databases created before.
function addColumn(table, column, definition) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumn('admins', 'push_token', 'TEXT');
// Multi-branch: staff roles, the customer's chosen branch and location, and the branch of every record.
addColumn('admins', 'role', "TEXT NOT NULL DEFAULT 'SUPER_ADMIN'"); // SUPER_ADMIN | BRANCH_MANAGER | DELIVERY_PARTNER
addColumn('admins', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE SET NULL');
addColumn('users', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE SET NULL');
addColumn('users', 'lat', 'REAL');
addColumn('users', 'lng', 'REAL');
addColumn('orders', 'branch_id', 'INTEGER REFERENCES branches(id)');
addColumn('stock_movements', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE CASCADE');
addColumn('admin_notifications', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE CASCADE');
addColumn('offers', 'branch_id', 'INTEGER REFERENCES branches(id) ON DELETE CASCADE'); // NULL = all branches
addColumn('offers', 'notified_at', 'TEXT'); // last time customers were told about this offer
addColumn('products', 'barcode', 'TEXT'); // text, so leading zeros are kept
addColumn('users', 'offer_alerts', 'INTEGER NOT NULL DEFAULT 1'); // 0 = the customer switched offer alerts off

// Live delivery tracking: delivery partners (role DELIVERY_PARTNER) with their latest position, the partner on each
// order, and the exact spot to deliver to. A position is kept only while something is out for delivery.
addColumn('admins', 'phone', 'TEXT');
addColumn('admins', 'lat', 'REAL');
addColumn('admins', 'lng', 'REAL');
addColumn('admins', 'located_at', 'TEXT');
addColumn('users', 'pin_lat', 'REAL'); // the customer's door, set by them on a map
addColumn('users', 'pin_lng', 'REAL');
addColumn('orders', 'partner_id', 'INTEGER REFERENCES admins(id) ON DELETE SET NULL');
addColumn('orders', 'partner_name', 'TEXT'); // kept when the login is deleted
addColumn('orders', 'dest_lat', 'REAL');
addColumn('orders', 'dest_lng', 'REAL');
addColumn('orders', 'nearby_notified_at', 'TEXT');

// First start with branches: create three starter branches, give every existing product to all of them
// at today's price and stock, and put existing orders, stock history and alerts under the first branch.
const STARTER_BRANCHES = [
  ['Mohana Mart Anna Nagar', '2nd Avenue, Anna Nagar', 'Anna Nagar', 'Chennai', '600040', '+91 98765 43210', 13.085, 80.2101],
  ['Mohana Mart Velachery', '100 Feet Road, Velachery', 'Velachery', 'Chennai', '600042', '+91 98765 43211', 12.9791, 80.2209],
  ['Mohana Mart Guduvanchery', 'GST Road, Guduvanchery', 'Guduvanchery', 'Chengalpattu', '603202', '+91 98765 43212', 12.845, 80.06],
];
if (!db.prepare('SELECT 1 FROM branches LIMIT 1').get()) {
  db.exec('BEGIN');
  try {
    STARTER_BRANCHES.forEach((b, i) =>
      db.prepare('INSERT INTO branches (name, address, area, city, pincode, phone, lat, lng, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...b, i)
    );
    db.exec(`
      INSERT OR IGNORE INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available)
        SELECT b.id, p.id, p.price, p.mrp, p.stock, p.low_stock_threshold, 1 FROM products p CROSS JOIN branches b;
      UPDATE orders SET branch_id = (SELECT MIN(id) FROM branches) WHERE branch_id IS NULL;
      UPDATE stock_movements SET branch_id = (SELECT MIN(id) FROM branches) WHERE branch_id IS NULL;
      UPDATE admin_notifications SET branch_id = (SELECT MIN(id) FROM branches) WHERE branch_id IS NULL AND (order_id IS NOT NULL OR product_id IS NOT NULL);
    `);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Branch management: a unique branch ID shown to staff, a status (ACTIVE, TEMP_CLOSED: customers can
// see it but not order; INACTIVE: hidden from customers, orders kept), a note for customers and a map link.
// is_active stays in step with status (it is 0 only for INACTIVE) so older queries keep working.
addColumn('branches', 'code', 'TEXT');
addColumn('branches', 'status', "TEXT NOT NULL DEFAULT 'ACTIVE'");
addColumn('branches', 'status_note', 'TEXT');
addColumn('branches', 'maps_url', 'TEXT');
db.exec(`
  UPDATE branches SET status = 'INACTIVE' WHERE is_active = 0 AND status != 'INACTIVE';
  UPDATE branches SET code = 'BR' || printf('%03d', id) WHERE code IS NULL OR trim(code) = '';
  CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_code ON branches(lower(code));
`);

// ---------- Indexes for the columns we filter, join and sort by ----------
db.exec(`
DROP INDEX IF EXISTS idx_orders_user;          -- replaced by idx_orders_user_created
DROP INDEX IF EXISTS idx_orders_status;        -- replaced by idx_orders_status_created
DROP INDEX IF EXISTS idx_stock_mov_product;    -- replaced by idx_stock_mov_product_created
DROP INDEX IF EXISTS idx_order_items_order;    -- replaced by idx_order_items_order_cover (covers order lines in reports)
DROP INDEX IF EXISTS idx_orders_created;       -- replaced by idx_orders_created_report (covers the sales reports)
-- Orders: delivery board, slot capacity, payment filters
CREATE INDEX IF NOT EXISTS idx_orders_delivery_date ON orders(delivery_date, status);
CREATE INDEX IF NOT EXISTS idx_orders_partner ON orders(partner_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_payment ON orders(payment_status, status);
-- Order detail timeline (was a full table scan)
CREATE INDEX IF NOT EXISTS idx_order_history_order ON order_status_history(order_id);
-- Stock movements: 30-day inventory report
CREATE INDEX IF NOT EXISTS idx_stock_mov_created ON stock_movements(created_at, reason);
-- Products: storefront filters and sorts
CREATE INDEX IF NOT EXISTS idx_products_active_category ON products(is_active, category_id, name);
CREATE INDEX IF NOT EXISTS idx_products_active_featured ON products(is_active, is_featured, name);
CREATE INDEX IF NOT EXISTS idx_products_active_price ON products(is_active, price);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_stock ON products(stock);
-- Customers list sort; categories and offers ordering
CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(is_active, sort_order, name);
CREATE INDEX IF NOT EXISTS idx_offers_sort ON offers(is_active, sort_order);
-- Notifications: unread count
CREATE INDEX IF NOT EXISTS idx_admin_notif_unread ON admin_notifications(is_read);
-- Branches: storefront by branch, stock filters, per-branch orders, history and alerts
CREATE INDEX IF NOT EXISTS idx_bp_branch_avail ON branch_products(branch_id, is_available, product_id);
CREATE INDEX IF NOT EXISTS idx_bp_product ON branch_products(product_id);
CREATE INDEX IF NOT EXISTS idx_bp_branch_stock ON branch_products(branch_id, stock);
CREATE INDEX IF NOT EXISTS idx_orders_branch_created ON orders(branch_id, created_at, status, total);
CREATE INDEX IF NOT EXISTS idx_orders_branch_status ON orders(branch_id, status);
CREATE INDEX IF NOT EXISTS idx_stock_mov_branch ON stock_movements(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_admin_notif_branch ON admin_notifications(branch_id, id);
CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id);
`);
db.exec('PRAGMA optimize');

// Older uploads were saved as absolute URLs (e.g. http://localhost:4000/uploads/x.jpg), which phones can't reach.
// Store links to this server's own uploads as relative paths (external image URLs are left alone).
{
  const { toRelative } = require('./lib/imageUrls');
  for (const table of ['products', 'categories', 'order_items']) {
    for (const row of db.prepare(`SELECT id, image_url FROM ${table} WHERE image_url LIKE 'http%/uploads/%'`).all()) {
      const rel = toRelative(row.image_url);
      if (rel !== row.image_url) db.prepare(`UPDATE ${table} SET image_url = ? WHERE id = ?`).run(rel, row.id);
    }
  }
}

const DEFAULT_SETTINGS = {
  store_name: 'Mohana Mart',
  store_phone: '+91 98765 43210',
  store_upi_id: 'mpmart@upi',
  store_open_time: '07:00',
  store_close_time: '22:00',
  immediate_enabled: 'true',
  immediate_eta_minutes: '45',
  immediate_charge: '49',
  regular_charge: '30',
  free_delivery_above: '499',
  min_order_amount: '99',
  booking_days_ahead: '7',
  slot_cutoff_minutes: '60',
  serviceable_pincodes: '',
  return_home_minutes: '5', // app: back to Home after this many minutes away
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(k, v);
// Rebrand to Mohana Mart: rename the old default store and starter branches only if they were never changed.
db.exec(`
  UPDATE settings SET value = 'Mohana Mart' WHERE key = 'store_name' AND value IN ('FreshMart Supermarket', 'MPMart Supermarket');
  UPDATE branches SET name = replace(name, 'MPMart ', 'Mohana Mart ')
    WHERE name IN ('MPMart Anna Nagar', 'MPMart Velachery', 'MPMart Guduvanchery');
  UPDATE offers SET color = '#2E7D32' WHERE lower(color) = '#16a34a'; -- old theme green
`);
db.exec("UPDATE settings SET value = 'mpmart@upi' WHERE key = 'store_upi_id' AND value = 'freshmart@upi'");

/** Run fn inside a transaction; rolls back on throw. */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** node:sqlite rejects `undefined` and booleans as parameters. */
function p(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

// Prepared statements are cached by SQL text, so each query is compiled once instead of on every call.
const stmtCache = new Map();
function stmt(sql) {
  let s = stmtCache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    if (stmtCache.size > 500) stmtCache.clear(); // dynamic SQL (IN lists, filters) can't grow it without bound
    stmtCache.set(sql, s);
  }
  return s;
}

const q = {
  get: (sql, ...args) => stmt(sql).get(...args.map(p)),
  all: (sql, ...args) => stmt(sql).all(...args.map(p)),
  run: (sql, ...args) => stmt(sql).run(...args.map(p)),
};

// Settings are read on almost every request (quotes, delivery options, store info) but change rarely,
// so they are cached until the admin saves Settings. Callers get a copy they may modify safely.
function getSettings() {
  const { cached } = require('./lib/cache');
  const s = cached('settings', ['settings'], () =>
    Object.fromEntries(q.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]))
  );
  return { ...s };
}

module.exports = { db, q, tx, p, getSettings, DEFAULT_SETTINGS };
