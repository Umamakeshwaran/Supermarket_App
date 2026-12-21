// Seeds the first Super Admin, delivery slots, categories, sample products, offers and a demo customer.
// Usage: npm run seed          (only fills empty tables)
//        npm run seed:reset    (DELETES all data first — development only)
const bcrypt = require('bcryptjs');
const config = require('./config');
const { db, q, tx } = require('./db');

const reset = process.argv.includes('--reset');
if (reset && config.env === 'production') {
  console.error('Refusing to reset in production.');
  process.exit(1);
}

const CATEGORIES = [
  ['Fruits', '🍎', '#FFE4E1'],
  ['Vegetables', '🥦', '#E3F6E5'],
  ['Dairy & Eggs', '🥛', '#E6F0FF'],
  ['Bakery', '🍞', '#FFF1D6'],
  ['Rice, Atta & Dals', '🌾', '#F5ECD7'],
  ['Oils & Masalas', '🫙', '#FFE9D2'],
  ['Snacks', '🍪', '#FDE7F3'],
  ['Beverages', '🧃', '#E0F7F7'],
  ['Personal Care', '🧴', '#EFE7FF'],
  ['Household', '🧽', '#E8F1F8'],
];

// [name, category, price, mrp, unit, stock, emoji, featured, description]
const PRODUCTS = [
  ['Shimla Apple', 'Fruits', 189, 220, '1 kg', 60, '🍎', 1, 'Crisp, juicy apples from Himachal orchards.'],
  ['Robusta Banana', 'Fruits', 49, 60, '1 dozen', 80, '🍌', 1, 'Naturally ripened, rich in potassium.'],
  ['Nagpur Orange', 'Fruits', 99, 120, '1 kg', 45, '🍊', 0, 'Sweet and tangy, full of vitamin C.'],
  ['Alphonso Mango', 'Fruits', 499, 599, '1 dozen', 8, '🥭', 1, 'The king of mangoes from Ratnagiri.'],
  ['Green Grapes', 'Fruits', 89, 110, '500 g', 30, '🍇', 0, 'Seedless, crunchy green grapes.'],
  ['Pomegranate', 'Fruits', 159, 180, '1 kg', 0, '🍎', 0, 'Ruby-red arils, great for juice.'],
  ['Tomato (Hybrid)', 'Vegetables', 32, 40, '1 kg', 120, '🍅', 1, 'Farm-fresh firm tomatoes.'],
  ['Onion', 'Vegetables', 38, 45, '1 kg', 150, '🧅', 0, 'Medium-size red onions.'],
  ['Potato', 'Vegetables', 30, 35, '1 kg', 140, '🥔', 0, 'All-purpose potatoes.'],
  ['Carrot (Ooty)', 'Vegetables', 56, 65, '500 g', 40, '🥕', 0, 'Sweet Ooty carrots.'],
  ['Broccoli', 'Vegetables', 69, 85, '1 pc (~300 g)', 6, '🥦', 0, 'Fresh green broccoli florets.'],
  ['Green Chilli', 'Vegetables', 15, 20, '100 g', 50, '🌶️', 0, 'Spicy green chillies.'],
  ['Coriander Leaves', 'Vegetables', 12, 15, '1 bunch', 35, '🌿', 0, 'Fresh aromatic coriander.'],
  ['Toned Milk', 'Dairy & Eggs', 27, 28, '500 ml', 200, '🥛', 1, 'Pasteurised toned milk.'],
  ['Farm Eggs', 'Dairy & Eggs', 84, 90, '12 pcs', 70, '🥚', 0, 'Fresh white eggs.'],
  ['Fresh Paneer', 'Dairy & Eggs', 95, 110, '200 g', 25, '🧀', 1, 'Soft malai paneer.'],
  ['Curd (Dahi)', 'Dairy & Eggs', 35, 40, '400 g', 9, '🥣', 0, 'Thick set curd.'],
  ['Salted Butter', 'Dairy & Eggs', 56, 60, '100 g', 40, '🧈', 0, 'Creamy salted butter.'],
  ['Brown Bread', 'Bakery', 45, 50, '400 g', 30, '🍞', 0, 'Whole wheat brown bread.'],
  ['Pav (Ladi)', 'Bakery', 30, 35, '6 pcs', 25, '🥖', 0, 'Soft fresh pav.'],
  ['Butter Croissant', 'Bakery', 79, 99, '2 pcs', 12, '🥐', 0, 'Flaky all-butter croissants.'],
  ['Sona Masoori Rice', 'Rice, Atta & Dals', 349, 399, '5 kg', 50, '🍚', 1, 'Aged, light and aromatic.'],
  ['Basmati Rice', 'Rice, Atta & Dals', 189, 230, '1 kg', 40, '🍚', 0, 'Long-grain premium basmati.'],
  ['Whole Wheat Atta', 'Rice, Atta & Dals', 289, 330, '5 kg', 45, '🌾', 0, 'Chakki-fresh atta.'],
  ['Toor Dal', 'Rice, Atta & Dals', 165, 185, '1 kg', 60, '🫘', 0, 'Unpolished toor dal.'],
  ['Moong Dal', 'Rice, Atta & Dals', 139, 160, '1 kg', 4, '🫘', 0, 'Yellow split moong.'],
  ['Sunflower Oil', 'Oils & Masalas', 155, 180, '1 L', 70, '🌻', 0, 'Refined sunflower oil.'],
  ['Cold Pressed Groundnut Oil', 'Oils & Masalas', 299, 340, '1 L', 20, '🥜', 1, 'Wood-pressed (chekku) groundnut oil.'],
  ['Turmeric Powder', 'Oils & Masalas', 42, 50, '100 g', 55, '🟡', 0, 'Pure haldi powder.'],
  ['Garam Masala', 'Oils & Masalas', 68, 80, '100 g', 30, '🫙', 0, 'Aromatic blend of whole spices.'],
  ['Iodised Salt', 'Oils & Masalas', 28, 30, '1 kg', 100, '🧂', 0, 'Free-flowing iodised salt.'],
  ['Potato Chips', 'Snacks', 20, 20, '52 g', 90, '🥔', 0, 'Classic salted chips.'],
  ['Marie Biscuits', 'Snacks', 35, 40, '250 g', 60, '🍪', 0, 'Light tea-time biscuits.'],
  ['Roasted Cashews', 'Snacks', 249, 299, '200 g', 15, '🥜', 1, 'Lightly salted W320 cashews.'],
  ['Dark Chocolate', 'Snacks', 99, 120, '100 g', 22, '🍫', 0, '55% cocoa dark chocolate.'],
  ['Filter Coffee Powder', 'Beverages', 175, 200, '500 g', 30, '☕', 1, '80:20 coffee-chicory blend.'],
  ['Assam Tea', 'Beverages', 145, 170, '250 g', 40, '🍵', 0, 'Strong CTC Assam tea.'],
  ['Mango Juice', 'Beverages', 99, 110, '1 L', 35, '🧃', 0, 'Alphonso mango drink.'],
  ['Tender Coconut Water', 'Beverages', 45, 50, '200 ml', 7, '🥥', 0, 'Natural electrolytes.'],
  ['Mineral Water', 'Beverages', 20, 20, '1 L', 150, '💧', 0, 'Packaged drinking water.'],
  ['Neem Soap', 'Personal Care', 99, 120, '3 x 100 g', 40, '🧼', 0, 'Herbal neem bathing bars.'],
  ['Herbal Shampoo', 'Personal Care', 185, 210, '340 ml', 25, '🧴', 0, 'Gentle daily-use shampoo.'],
  ['Toothpaste', 'Personal Care', 95, 105, '150 g', 50, '🪥', 0, 'Fluoride toothpaste.'],
  ['Dishwash Liquid', 'Household', 105, 120, '500 ml', 35, '🧽', 0, 'Lemon dishwash gel.'],
  ['Detergent Powder', 'Household', 210, 245, '2 kg', 28, '🧺', 0, 'Front & top-load safe.'],
  ['Floor Cleaner', 'Household', 159, 189, '1 L', 3, '🧴', 0, 'Disinfectant floor cleaner.'],
  ['Garbage Bags', 'Household', 89, 99, '30 pcs', 45, '🗑️', 0, 'Medium, biodegradable.'],
];

const SLOTS = [
  ['Morning', '07:00', '09:00', 15],
  ['Late Morning', '09:00', '11:00', 15],
  ['Afternoon', '12:00', '14:00', 12],
  ['Evening', '16:00', '18:00', 15],
  ['Night', '18:00', '20:00', 15],
  ['Late Night', '20:00', '22:00', 10],
];

const OFFERS = [
  ['Fresh Fruit Fest', 'Up to 25% off on seasonal fruits', '25% OFF', '#2E7D32', '🍓', 'Fruits'],
  ['Free Delivery', 'On all regular orders above ₹499', 'FREE', '#2563eb', '🚚', null],
  ['Daily Essentials', 'Milk, eggs, bread & more at best prices', 'SAVE', '#f59e0b', '🥛', 'Dairy & Eggs'],
  ['Pantry Stock-up', 'Rice, atta & dals at lowest prices', 'BIG SAVE', '#9333ea', '🌾', 'Rice, Atta & Dals'],
];

tx(() => {
  if (reset) {
    // Branches stay (the server creates the three starter branches on first start); everything else goes.
    for (const t of ['admin_notifications', 'stock_movements', 'order_status_history', 'order_items', 'orders',
      'offers', 'branch_products', 'products', 'categories', 'delivery_slots', 'delivery_closed_dates', 'users', 'admins']) {
      db.exec(`DELETE FROM ${t}`);
    }
    db.exec("DELETE FROM sqlite_sequence WHERE name != 'branches'");
  }

  if (!q.get('SELECT 1 FROM admins LIMIT 1')) {
    q.run('INSERT INTO admins (name, email, password_hash) VALUES (?, ?, ?)',
      config.admin.name, config.admin.email.toLowerCase(), bcrypt.hashSync(config.admin.password, 10));
    console.log(`Created Super Admin: ${config.admin.email}`);
  }

  if (!q.get('SELECT 1 FROM delivery_slots LIMIT 1')) {
    for (const s of SLOTS) q.run('INSERT INTO delivery_slots (label, start_time, end_time, capacity) VALUES (?, ?, ?, ?)', ...s);
    console.log(`Created ${SLOTS.length} delivery slots`);
  }

  if (!q.get('SELECT 1 FROM categories LIMIT 1')) {
    CATEGORIES.forEach(([name, emoji, color], i) =>
      q.run('INSERT INTO categories (name, emoji, color, sort_order) VALUES (?, ?, ?, ?)', name, emoji, color, i));
    console.log(`Created ${CATEGORIES.length} categories`);
  }

  if (!q.get('SELECT 1 FROM products LIMIT 1')) {
    const catId = Object.fromEntries(q.all('SELECT id, name FROM categories').map((c) => [c.name, c.id]));
    const branches = q.all('SELECT id, name FROM branches ORDER BY sort_order, id');
    PRODUCTS.forEach(([name, cat, price, mrp, unit, stock, emoji, featured, description], i) => {
      const info = q.run(
        `INSERT INTO products (name, description, category_id, price, mrp, unit, stock, low_stock_threshold, emoji, is_featured)
         VALUES (?, ?, ?, ?, ?, ?, 0, 10, ?, ?)`,
        name, description, catId[cat], price, mrp, unit, emoji, featured
      );
      // Sample branch differences: the second branch carries less stock; the third sells most items,
      // a little cheaper, and skips a few.
      branches.forEach((b, bi) => {
        const branchStock = bi === 0 ? stock : bi === 1 ? Math.round(stock * 0.6) : Math.round(stock * 0.8);
        const branchPrice = bi === 2 ? Math.max(1, Math.round(price * 0.98)) : price;
        const sold = !(bi === 2 && i % 9 === 4);
        q.run(
          `INSERT INTO branch_products (branch_id, product_id, price, mrp, stock, low_stock_threshold, is_available)
           VALUES (?, ?, ?, ?, ?, 10, ?)`,
          b.id, info.lastInsertRowid, branchPrice, mrp, branchStock, sold ? 1 : 0
        );
        if (branchStock > 0) {
          q.run(
            "INSERT INTO stock_movements (branch_id, product_id, change, reason, reference, stock_after) VALUES (?, ?, ?, 'INITIAL', 'Seed data', ?)",
            b.id, info.lastInsertRowid, branchStock, branchStock
          );
        }
      });
    });
    console.log(`Created ${PRODUCTS.length} sample products at ${branches.length} branches`);
  }

  if (!q.get('SELECT 1 FROM offers LIMIT 1')) {
    const catId = Object.fromEntries(q.all('SELECT id, name FROM categories').map((c) => [c.name, c.id]));
    OFFERS.forEach(([title, subtitle, badge, color, emoji, cat], i) =>
      q.run('INSERT INTO offers (title, subtitle, badge, color, emoji, category_id, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
        title, subtitle, badge, color, emoji, cat ? catId[cat] : null, i));
    console.log(`Created ${OFFERS.length} offers`);
  }

  if (config.env !== 'production' && !q.get('SELECT 1 FROM users LIMIT 1')) {
    q.run(
      `INSERT INTO users (name, mobile, password_hash, address_line1, address_line2, landmark, city, state, pincode, branch_id, lat, lng)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT MIN(id) FROM branches), 13.0878, 80.2085)`,
      'Demo Customer', '9876543210', bcrypt.hashSync('Demo@123', 10),
      'No. 12, 3rd Cross Street', 'Anna Nagar', 'Tower Park', 'Chennai', 'Tamil Nadu', '600040'
    );
    console.log('Created demo customer: 9876543210 / Demo@123');
  }

  // A demo branch manager for trying the branch-manager view (never in production).
  if (config.env !== 'production' && !q.get("SELECT 1 FROM admins WHERE role = 'BRANCH_MANAGER'")) {
    q.run(
      "INSERT INTO admins (name, email, password_hash, role, branch_id) VALUES (?, ?, ?, 'BRANCH_MANAGER', (SELECT MIN(id) FROM branches))",
      'Anna Nagar Manager', 'manager@freshmart.local', bcrypt.hashSync('Manager@123', 10)
    );
    console.log('Created demo branch manager: manager@freshmart.local / Manager@123');
  }
});

console.log('Seed complete.');
