# API Reference

Base URL: `https://<your-api>/api`. JSON in, JSON out. Errors return `{ "error": "message" }` with a 4xx/5xx status.
Auth: `Authorization: Bearer <token>` (JWT). Customer tokens come from `/auth/*`, admin tokens from `/admin/login`.

**Branch fields.** `code` (branch ID), `status` (`ACTIVE`, `TEMP_CLOSED`, `INACTIVE`), `statusLabel`, `statusNote` (message for customers), `orderable` (Active), `mapsUrl` (the saved Google Maps link, or one built from the coordinates), plus address, `lat`/`lng`, hours, delivery area and options. Inactive branches never appear in customer endpoints. Temporarily closed ones appear with `orderable: false`, are not suggested, offer no delivery, and `POST /orders` returns `409`.

**Branches.** Every customer request is answered for one branch: send `X-Branch-Id: <id>` (or `?branch=<id>`). Without it the server uses the customer's saved branch, else the first active branch, so older app versions keep working. A branch that is switched off returns `409`.

Money values are numbers in ₹. Dates are `YYYY-MM-DD` in IST; timestamps are ISO-8601 UTC.

## Public

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/branches` | Query `lat`, `lng`, `pincode` (all optional) → `{ branches[], recommendedId, reason }`. Branches are sorted nearest first, each with `distanceKm`, `isOpen`, `servesPincode`, hours and delivery options. `reason` is `pincode` (branch lists that PIN, or the closest PIN when there is no location), `location` (nearest), or `default` |
| GET | `/branches/:id` | One branch customers can see (404 if Inactive) |
| GET | `/store` | Store name, phone, UPI ID, delivery charges, minimum order, and the selected `branch` |
| GET | `/categories` | Active categories with product counts at the branch |
| GET | `/products` | Only products sold at the branch, with its price, MRP and stock. Query: `ids=1,2,3` (re-price a cart), `search`, `search`, `category`, `featured=true`, `inStock=true`, `limit` (1-500), `onOffer=true`, `minPrice`, `maxPrice`, `sort` (`popular`, `price_asc`, `price_desc`, `discount`, `name`, `newest`) |
| GET | `/stock/version` | `{ branchId, version }`: changes whenever stock, prices or products of the branch change. The app compares it after being offline or in the background |
| GET | `/products/:id` | One product at the branch; `404` if that branch does not sell it |
| GET | `/offers/announcement` | Newest active offer announced in the last 3 days at this branch: `{ offer: {id, title, subtitle, badge, color, emoji, categoryId, notifiedAt} \| null }`. The app shows it once as a pop-up |
| GET | `/offers` | Active offers for all branches plus the branch's own |
| GET | `/delivery/options` | `branch`, then `immediate {available, etaMinutes, reason, charge}` and `regular {charge, freeAbove, days[{date, available, closed, slots[{id,label,startTime,endTime,remaining,available}]}]}` |

## Customer auth & profile

| Method | Path | Body |
|---|---|---|
| POST | `/auth/register` | `{ name, mobile, password, dob?, address: { line1, line2?, landmark?, city, state, pincode }, branchId?, lat?, lng? }` → `{ token, user }`. Without `branchId` the server picks the recommended branch |
| PUT | `/auth/me/branch` | `{ branchId, lat?, lng? }`: the branch the customer shops from (`user.branchId`, `user.branchName`) |
| POST | `/auth/login` | `{ mobile, password }` → `{ token, user }` |
| GET | `/auth/me` | → `{ user }` |
| PUT | `/auth/me` | `{ name?, dob?, address? }` |
| PUT | `/auth/me/pin` | `{ pin: { lat, lng } \| null }`: the customer's door on the map (`user.pin`). Cleared when the address changes |
| PUT | `/auth/me/password` | `{ currentPassword, newPassword }` |
| PUT | `/auth/me/offer-alerts` | `{ enabled }`: offer notifications on or off (`user.offerAlerts`) |
| PUT | `/auth/me/push-token` | `{ token }` (Expo push token, or `null` on logout) |
| DELETE | `/auth/me` | `{ password }`: erases personal data, keeps anonymised orders |

Validation: mobile = 10-digit Indian number starting 6-9; PIN = 6 digits; password ≥ 6 chars. If *Serviceable PIN codes* is set in Settings, other PINs are rejected, and a PIN must be served by at least one active branch.

## Customer orders

| Method | Path | Body / notes |
|---|---|---|
| POST | `/orders/quote` | `{ items:[{productId, quantity}], deliveryType }` → live prices, stock problems, delivery charge, total |
| POST | `/orders` | `{ items, deliveryType: "IMMEDIATE"\|"REGULAR", deliveryDate?, slotId?, paymentPreference: "COD"\|"UPI", notes?, expectedTotal?, branchId? }`. The order belongs to that branch (`order.branch`); its stock, hours, slots and delivery area apply |
| GET | `/orders` | Customer's orders (newest first) with items |
| GET | `/orders/:id` | Order with items and status history |
| GET | `/orders/:id/tracking` | → `{ tracking }`: `status, active, partner {name, phone}, location, lastUpdateAt, ageSeconds, live, destination, distanceKm, etaMinutes, nearby, otherStops, branch`. The position is only there while the order is `OUT_FOR_DELIVERY` |
| PUT | `/orders/:id/pin` | `{ pin: { lat, lng } }`: marks the door for an open order |
| POST | `/orders/:id/cancel` | `{ reason? }`. Allowed while `PENDING` or `CONFIRMED` |

Placing an order validates stock, max-per-order, minimum order, slot capacity/cut-off and store hours **inside a transaction**, reserves stock and returns `409` with a readable message if anything changed. If `expectedTotal` differs from the server total, it returns `409` so the app can re-confirm.

Order statuses: `PENDING → CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` (stock is returned).
Payment: `paymentStatus` `PENDING` until the admin records `PAID` with `paymentMethod` `COD`/`UPI`.

## Admin (all require admin token except login)

| Area | Endpoints |
|---|---|
| Roles | `SUPER_ADMIN` sees every branch and may pass `?branch=<id>` to any list, dashboard or report to narrow it. `BRANCH_MANAGER` is always limited to their own branch (`403` for others) and cannot change products, categories, offers, slots, settings or staff. `DELIVERY_PARTNER` can only use `/admin/my-deliveries` and their own login (`403` for everything else) |
| Auth | `POST /admin/login {email,password}`, `GET /admin/me`, `PUT /admin/me/password`, `PUT /admin/me/push-token {token}` (Mohana Mart app on an admin phone; `null` on logout) |
| Dashboard | `GET /admin/dashboard[?branch]`: includes `byBranch` figures when looking at all branches |
| Branches | Body fields: `code, name, address, area, city, state, pincode, phone, mapsUrl, lat, lng, openTime, closeTime, deliveryPincodes, deliveryRadiusKm, immediateEnabled, immediateEtaMinutes, regularEnabled, status, statusNote, sortOrder`. A `mapsUrl` with coordinates fills `lat`/`lng` when they are empty. Managers may change phone, hours, delivery switches and status (Active / Temporarily closed only). `GET/POST /admin/branches`, `GET/PUT/DELETE /admin/branches/:id`. POST accepts `copyFromBranchId` (copies the range with stock 0). Managers may only change phone, hours and delivery switches of their branch. Deleting a branch with orders switches it off instead |
| Staff | `GET/POST /admin/staff`, `PUT/DELETE /admin/staff/:id` `{name, email, password?, role, branchId?, phone?}` (Super Admin only) |
| Notifications | `GET /admin/notifications`, `POST /admin/notifications/read {ids?}` |
| Settings | `GET /admin/settings`, `PUT /admin/settings {key: value}`. `return_home_minutes` (1-120, default 5) reaches the app as `returnHomeMinutes` in `GET /store` |
| Uploads | `POST /admin/uploads` (multipart field `image`, ≤5 MB) → `{url}` |
| Categories | `GET/POST /admin/categories`, `PUT/DELETE /admin/categories/:id` |
| Products | `GET /admin/products?search&category&stock=low\|out[&branch]`, `GET/PUT/DELETE /admin/products/:id`, `POST /admin/products`. `search` matches name, description and barcode. `barcode` is text (leading zeros kept); one that another product has returns `409` with `details.code = DUPLICATE_BARCODE` unless `allowDuplicateBarcode: true` is sent. `GET /admin/products/barcode-check?barcode&except` lists products with that barcode. Body includes `branches: [{branchId, isAvailable, price, mrp?, stock, lowStockThreshold}]`. `PUT /admin/products/:id/branches/:branchId` changes one branch's price, stock and availability |
| Inventory | `GET /admin/inventory?search&category&stock[&branch]` (one row per product per branch; `search` matches name and barcode), `POST /admin/inventory/:id/adjust {mode: add\|remove\|set, quantity, note?, branchId}`, `GET /admin/inventory/movements` |
| Offers | `GET/POST /admin/offers`, `PUT/DELETE /admin/offers/:id`. Send `notify: true` with POST or PUT to announce an active offer; the answer has `notified: {customers, phones}` (`phones` = registered for push). `POST /admin/offers/:id/notify` announces it again (`409` within a minute) |
| Orders | `GET /admin/orders?status&search&deliveryType&paymentStatus&date&from&to&page&pageSize`, `GET /admin/orders/:id`, `PATCH /admin/orders/:id/status {status, note?}`, `PATCH /admin/orders/:id/schedule {deliveryType, deliveryDate, slotId?, etaMinutes?}`, `PATCH /admin/orders/:id/payment {paymentStatus, paymentMethod?, reference?}` |
| Delivery | `GET /admin/delivery/slots`, `POST/PUT/DELETE /admin/delivery/slots(/:id)`, `POST /admin/delivery/closed-dates {date, reason?}`, `DELETE /admin/delivery/closed-dates/:date`, `GET /admin/delivery/board?date` |
| Live deliveries | `GET /admin/delivery/live[?branch]` → `{ deliveries }`, `GET /admin/delivery/partners[?branch]` → `{ partners: [{id, name, phone, branchId, outNow, waiting}] }`, `PATCH /admin/orders/:id/partner {partnerId \| null}` (a partner of the order's branch) |
| My deliveries (delivery partner) | `GET /admin/my-deliveries`, `POST /admin/my-deliveries/location {lat, lng, accuracy?}` → `{ active }` (`0` = stop sharing), `POST /admin/my-deliveries/:id/start`, `/:id/nearby`, `/:id/delivered {paymentMethod?}` |
| Customers | `GET /admin/customers?search`, `GET /admin/customers/:id`, `PATCH /admin/customers/:id {isActive}` |
| Branch report | `GET /admin/reports/branches?from&to[&branch][&format=csv]` → `{ branches: [{branchId, branchCode, branchName, status, orders, delivered, cancelled, openOrders, outForDelivery, immediateOrders, regularOrders, avgDeliveryMinutes, grossSales, deliveredSales, avgOrderValue, cashCollected, upiCollected, paymentDue, deliveryCharges, products, lowStock, outOfStock, unitsInStock, stockValue}], total }` |
| Inventory Sync (Super Admin) | `GET /admin/inventory/sync?page` (history, `lastSync`, `productsWithoutBarcode`), `GET /admin/inventory/sync/template` (xlsx), `POST /admin/inventory/sync/preview` (multipart `file`; changes nothing; returns `{ sync, summary, rows }`), `POST /admin/inventory/sync/:id/confirm`, `POST /admin/inventory/sync/:id/cancel`, `GET /admin/inventory/sync/:id/errors` (xlsx) |
| Reports | `GET /admin/reports/sales?period=daily\|weekly\|monthly&from&to[&branch][&format=csv][&table=branches]`, `GET /admin/reports/inventory[?branch][&format=csv]`. Both include `byBranch` consolidated figures |

Deleting a product that appears in past orders hides it (`isActive=false`) instead, so order history stays intact.

## Real-time (Socket.IO at `/socket.io`)

Connect with `io(URL, { auth: { token } })`.

- Admin sockets join the `admins` room and receive:
  - `notification`: persisted alert `{ id, type: NEW_ORDER|LOW_STOCK|OUT_OF_STOCK|ORDER_CANCELLED, title, body, order_id, product_id, created_at, payload }`
  - `order:new` `{ order }` and `order:updated` `{ order }`
  - `inventory:synced` after an Excel sync. Staff also get an `INVENTORY_SYNC` alert when a sync made products run low or out
  - `delivery:location` `{ tracking }`: a partner moved (Super Admin and that branch's managers)
- Delivery partner sockets join only `staff:<id>` and receive `deliveries:changed`.
- Customer sockets join `user:<id>` and receive `order:updated`, and for their own order on the way `delivery:location` `{ tracking }` and `delivery:nearby`. They also join `customers` and receive `stock:changed` `{ versions: { [branchId]: version } }`; the app then reloads its branch's products and cart.

### Live tracking

A partner's latest position is kept only while they have an order `OUT_FOR_DELIVERY` and is erased when the last one is delivered or cancelled; no route history is stored. The arrival time is an estimate made on the server: straight-line distance × 1.3 at 20 km/h plus 2 minutes. A position older than 2 minutes counts as not live. The customer is told once per delivery that the partner is nearby (within 500 m, or when the partner taps the button).

## Push notifications

When an admin changes an order's status or schedule, the backend sends an Expo push (`https://exp.host/--/api/v2/push/send`) to the customer's registered token, with `data.orderId` so tapping it opens the order. Android uses the `orders` notification channel.

Offer announcements go to every active customer with offer alerts on (or one branch's customers), with `data.type = "OFFER"`, `categoryId` and `title`, on the `offers` channel, 100 phones per request.
