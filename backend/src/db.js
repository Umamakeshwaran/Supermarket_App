// SQLite database using Node's built-in driver (node:sqlite, Node >= 22.13).
// No native build step is needed, which keeps setup and deployment simple.
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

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
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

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
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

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
  reason TEXT NOT NULL,                 -- ORDER | CANCEL | RESTOCK | ADJUST | INITIAL
  reference TEXT,
  stock_after INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_mov_product ON stock_movements(product_id);

CREATE TABLE IF NOT EXISTS admin_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                   -- NEW_ORDER | LOW_STOCK | OUT_OF_STOCK | ORDER_CANCELLED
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
`;

db.exec(SCHEMA);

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
  store_name: 'MPMart Supermarket',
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
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(k, v);
// Rebrand FreshMart -> MPMart: update the old defaults only if the store never changed them.
db.exec("UPDATE settings SET value = 'MPMart Supermarket' WHERE key = 'store_name' AND value = 'FreshMart Supermarket'");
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

const q = {
  get: (sql, ...args) => db.prepare(sql).get(...args.map(p)),
  all: (sql, ...args) => db.prepare(sql).all(...args.map(p)),
  run: (sql, ...args) => db.prepare(sql).run(...args.map(p)),
};

function getSettings() {
  const rows = q.all('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

module.exports = { db, q, tx, p, getSettings, DEFAULT_SETTINGS };
