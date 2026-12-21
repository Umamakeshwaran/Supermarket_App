# Mohana Mart: Supermarket Inventory & Delivery App

A complete supermarket ordering system:

| Part | Tech | Folder |
|---|---|---|
| **Customer app** (Android + iOS, one codebase) | Expo SDK 58 · React Native 0.88 · React Navigation 7 | [`mobile/`](mobile) |
| **Super Admin dashboard** (responsive web) | React 19 · Vite 8 · Recharts · Socket.IO client | [`admin/`](admin) |
| **Backend API + database** | Node.js 22+ · Express 5 · SQLite (built-in `node:sqlite`) · Socket.IO · JWT | [`backend/`](backend) |
| **Docs** | Setup, deployment, API, store release KT | [`docs/`](docs) |

All prices are in Indian Rupees (₹). All dates and times are Indian Standard Time.

## Features

**Customers (mobile app)**
- Register with full name, mobile number, password, full delivery address and optional date of birth; log in with mobile + password
- Edit profile and delivery address, change password, delete account
- Home screen with featured offers, categories, featured products and best deals
- Browse by category, search, filters (price range, in stock, on offer) and sorting
- Product cards show image, name, price/MRP, discount and available quantity
- Add to Cart, increase/decrease quantity, Remove, cart total and savings
- **Checkout popup** with **Immediate Delivery** (ASAP, based on store hours) or **Regular Delivery** (choose an available date and time slot)
- Shows delivery address, item quantities, delivery charge and final amount before confirming
- **Pay at delivery**: Cash (COD) or UPI. Payment stays *Pending* until the store marks it paid
- Unique order ID (e.g. `MP-261219-7K3QX`), order history, live status timeline, cancel (while Pending/Confirmed), reorder
- Push notifications on every status change

**Super Admin (web dashboard)**
- Dashboard: total sales, new orders, pending deliveries, registered customers, low-stock and out-of-stock counts, 7-day sales chart
- **Instant new-order alerts**: sound, toast, browser notification and bell badge, over WebSockets
- Products: add, edit and remove products, images (upload or URL), prices, MRP and categories
- Categories and featured offers (home-screen banners)
- Inventory: stock levels, quick restock, add/remove/set adjustments, low-stock alerts, full stock movement log
- Orders: filter by status, delivery type and payment; customer details, delivery preference, order value; status workflow
- Delivery: per-day delivery board, reschedule orders, manage time slots and capacity, block holidays
- Payments: record the method (Cash/UPI) and reference, then mark the order Paid
- Customers: list, search, order history, enable/disable
- Reports: daily, weekly and monthly sales (gross, delivered, collected, cash vs UPI, top products, by category) and inventory reports, with CSV export
- Settings: store hours, delivery charges, free-delivery threshold, minimum order, immediate-delivery ETA, serviceable PIN codes, UPI ID

## Quick start (local)

Prerequisites: **Node.js 22.13+** (Node 24 recommended) and npm.

```powershell
# 1. Backend API (http://localhost:4000)
cd backend
copy .env.example .env
npm install
npm run seed          # creates admin, delivery slots, 47 sample products, demo customer
npm run dev
```

```powershell
# 2. Admin dashboard (http://localhost:5173), in a second terminal
cd admin
npm install
npm run dev
```

```powershell
# 3. Customer app, in a third terminal (install "Expo Go" on your phone, same Wi-Fi as your PC)
cd mobile
npm install
npx expo start        # scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

**Demo logins** (development only; change them before going live):

| App | Login | Password |
|---|---|---|
| Admin dashboard | `admin@freshmart.local` | `Admin@123` |
| Customer app | `9876543210` | `Demo@123` |

Run the end-to-end API check at any time with `cd backend && npm run smoke`.

## Documentation

- [docs/SETUP.md](docs/SETUP.md): detailed local setup and troubleshooting
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): putting the backend and admin dashboard online (Docker / VPS / Render / Railway), HTTPS and backups
- [docs/STORE_RELEASE_KT.md](docs/STORE_RELEASE_KT.md): **knowledge-transfer guide for publishing to the Google Play Store and Apple App Store**
- [docs/API.md](docs/API.md): REST API and real-time events reference
- [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md): day-to-day guide for the store's Super Admin

## Project structure

```
Supermarket_App/
├── backend/            Express API, SQLite schema, seed data, smoke test
│   ├── src/routes/     auth, catalog, orders, admin/* (catalog, orders, customers, reports)
│   ├── src/lib/        orders, delivery slots & charges, notifications, time (IST)
│   └── public/         privacy policy + account-deletion pages (store requirements)
├── admin/              React dashboard (Vite); `npm run build` → admin/dist (served by backend)
├── mobile/             Expo app: App.js, src/screens, src/components, app.json, eas.json
├── docs/               Documentation
├── Dockerfile          Single image: API + built admin dashboard
└── docker-compose.yml  One-command production-style run with a persistent data volume
```
