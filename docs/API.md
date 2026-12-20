# API Reference

Base URL: `https://<your-api>/api`. JSON in, JSON out. Errors return `{ "error": "message" }` with a 4xx/5xx status.
Auth: `Authorization: Bearer <token>` (JWT). Customer tokens come from `/auth/*`, admin tokens from `/admin/login`.

Money values are numbers in ₹. Dates are `YYYY-MM-DD` in IST; timestamps are ISO-8601 UTC.

## Public

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/store` | Store name, phone, UPI ID, hours, delivery charges, minimum order |
| GET | `/categories` | Active categories with product counts |
| GET | `/products` | Query: `search`, `category`, `featured=true`, `inStock=true`, `onOffer=true`, `minPrice`, `maxPrice`, `sort` (`popular`, `price_asc`, `price_desc`, `discount`, `name`, `newest`) |
| GET | `/products/:id` | One product |
| GET | `/offers` | Active home-screen offers |
| GET | `/delivery/options` | `immediate {available, etaMinutes, reason, charge}` and `regular {charge, freeAbove, days[{date, available, closed, slots[{id,label,startTime,endTime,remaining,available}]}]}` |

## Customer auth & profile

| Method | Path | Body |
|---|---|---|
| POST | `/auth/register` | `{ name, mobile, password, dob?, address: { line1, line2?, landmark?, city, state, pincode } }` → `{ token, user }` |
| POST | `/auth/login` | `{ mobile, password }` → `{ token, user }` |
| GET | `/auth/me` | → `{ user }` |
| PUT | `/auth/me` | `{ name?, dob?, address? }` |
| PUT | `/auth/me/password` | `{ currentPassword, newPassword }` |
| PUT | `/auth/me/push-token` | `{ token }` (Expo push token, or `null` on logout) |
| DELETE | `/auth/me` | `{ password }`: erases personal data, keeps anonymised orders |

Validation: mobile = 10-digit Indian number starting 6-9; PIN = 6 digits; password ≥ 6 chars. If *Serviceable PIN codes* is set in Settings, other PINs are rejected.

## Customer orders

| Method | Path | Body / notes |
|---|---|---|
| POST | `/orders/quote` | `{ items:[{productId, quantity}], deliveryType }` → live prices, stock problems, delivery charge, total |
| POST | `/orders` | `{ items, deliveryType: "IMMEDIATE"\|"REGULAR", deliveryDate?, slotId?, paymentPreference: "COD"\|"UPI", notes?, expectedTotal? }` |
| GET | `/orders` | Customer's orders (newest first) with items |
| GET | `/orders/:id` | Order with items and status history |
| POST | `/orders/:id/cancel` | `{ reason? }`. Allowed while `PENDING` or `CONFIRMED` |

Placing an order validates stock, max-per-order, minimum order, slot capacity/cut-off and store hours **inside a transaction**, reserves stock and returns `409` with a readable message if anything changed. If `expectedTotal` differs from the server total, it returns `409` so the app can re-confirm.

Order statuses: `PENDING → CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` (stock is returned).
Payment: `paymentStatus` `PENDING` until the admin records `PAID` with `paymentMethod` `COD`/`UPI`.

## Admin (all require admin token except login)

| Area | Endpoints |
|---|---|
| Auth | `POST /admin/login {email,password}`, `GET /admin/me`, `PUT /admin/me/password`, `PUT /admin/me/push-token {token}` (MPMart app on an admin phone; `null` on logout) |
| Dashboard | `GET /admin/dashboard` |
| Notifications | `GET /admin/notifications`, `POST /admin/notifications/read {ids?}` |
| Settings | `GET /admin/settings`, `PUT /admin/settings {key: value}` |
| Uploads | `POST /admin/uploads` (multipart field `image`, ≤5 MB) → `{url}` |
| Categories | `GET/POST /admin/categories`, `PUT/DELETE /admin/categories/:id` |
| Products | `GET /admin/products?search&category&stock=low\|out`, `GET/PUT/DELETE /admin/products/:id`, `POST /admin/products` |
| Inventory | `POST /admin/inventory/:id/adjust {mode: add\|remove\|set, quantity, note?}`, `GET /admin/inventory/movements` |
| Offers | `GET/POST /admin/offers`, `PUT/DELETE /admin/offers/:id` |
| Orders | `GET /admin/orders?status&search&deliveryType&paymentStatus&date&from&to&page&pageSize`, `GET /admin/orders/:id`, `PATCH /admin/orders/:id/status {status, note?}`, `PATCH /admin/orders/:id/schedule {deliveryType, deliveryDate, slotId?, etaMinutes?}`, `PATCH /admin/orders/:id/payment {paymentStatus, paymentMethod?, reference?}` |
| Delivery | `GET /admin/delivery/slots`, `POST/PUT/DELETE /admin/delivery/slots(/:id)`, `POST /admin/delivery/closed-dates {date, reason?}`, `DELETE /admin/delivery/closed-dates/:date`, `GET /admin/delivery/board?date` |
| Customers | `GET /admin/customers?search`, `GET /admin/customers/:id`, `PATCH /admin/customers/:id {isActive}` |
| Reports | `GET /admin/reports/sales?period=daily\|weekly\|monthly&from&to[&format=csv]`, `GET /admin/reports/inventory[?format=csv]` |

Deleting a product that appears in past orders hides it (`isActive=false`) instead, so order history stays intact.

## Real-time (Socket.IO at `/socket.io`)

Connect with `io(URL, { auth: { token } })`.

- Admin sockets join the `admins` room and receive:
  - `notification`: persisted alert `{ id, type: NEW_ORDER|LOW_STOCK|OUT_OF_STOCK|ORDER_CANCELLED, title, body, order_id, product_id, created_at, payload }`
  - `order:new` `{ order }` and `order:updated` `{ order }`
- Customer sockets join `user:<id>` and receive `order:updated`.

## Push notifications

When an admin changes an order's status or schedule, the backend sends an Expo push (`https://exp.host/--/api/v2/push/send`) to the customer's registered token, with `data.orderId` so tapping it opens the order. Android uses the `orders` notification channel.
