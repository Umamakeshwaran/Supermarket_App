# Super Admin Guide (daily operations)

Open the dashboard URL (for example `https://api.mpmart.in`) on a desktop, tablet or phone and sign in.

## Branches, managers and who sees what

Mohana Mart runs three branches (Anna Nagar, Velachery, Guduvanchery to start with). Each branch has its own products, prices, stock, offers, opening hours, delivery area and orders.

- **Super Admin** sees every branch. Use the **branch selector at the top** of the dashboard (or the branch chips in the app) to look at *All branches* together or one branch. Only the Super Admin can add or edit products, categories, offers, delivery slots, settings, branches and staff.
- **Branch manager** sees only their own branch: its orders, deliveries, stock, customers and reports. They can update order status and payments, change stock, change a product's price or availability *at their branch*, and set their branch's phone, hours and delivery switches.

**Branches page** (sidebar → Branches): add and edit branches at any time; no app update is needed. For each branch set:
- **Name** and **Branch ID** (e.g. BR004; left empty, the next free ID is given). The ID appears in reports, the CSV export and invoices.
- **Address**: street, area/locality, city, state, PIN code.
- **Google Maps link**: in Google Maps open the shop → *Share* → *Copy link* and paste it. Customers get it as *Directions*. A full link (with `@13.08,80.21` in it) fills in the latitude and longitude, and a map preview appears so you can check the pin. Short `maps.app.goo.gl` links don't contain coordinates: then type them, or tap *Use this device's location* while standing in the shop.
- **Phone**, **opening and closing hours**.
- **Delivery area**: the PIN codes it delivers to (empty = any) and the radius within which it is suggested first.
- **Delivery options**: Immediate (and its delivery time) and Regular (date and slot).
- **Status**:
  - *Active*: customers can pick it and order.
  - *Temporarily closed*: customers still see it, with your message (e.g. "Closed for Pongal, open 17 Jan"), but cannot order, and it is not suggested. Branch managers can set and clear this for their own branch.
  - *Inactive*: hidden from customers. Its orders, invoices and reports are kept. Only the Super Admin can do this.

**Adding a branch** (future expansion):
1. Branches → *Add branch*; choose which products it starts with (another branch's list and prices, or every product). Stock starts at 0.
2. Products / Inventory → pick the new branch at the top → set its prices and stock.
3. Staff → create its branch manager.
4. Set it *Active*. It appears in the customer app straight away: nearest-branch suggestions, branch list and map.

At least one branch always stays open for orders. *Remove* deletes a branch with no orders. A branch with orders is made Inactive instead.

**Staff page** (Super Admin): create logins for branch managers (role *Branch manager* + their branch), delivery partners (role *Delivery partner* + their branch and mobile number) or other Super Admins. At least one Super Admin always stays.

**Products**: the product form has a **Branch location, price and stock** table. Tick *Sold at* for each branch that sells it and enter that branch's price, MRP, stock and low-stock alert level. Use the branch filter at the top to see one branch's prices and stock.

**Barcode** (Super Admin, in Add product and Edit): the first field in the form; type it in. Leading zeros are kept. If another product already has the barcode, a warning names it and saving asks you to confirm. Customers don't see barcodes.

**Customers** choose their branch in the app: it is suggested from their location (or their delivery PIN code if location is off), and they can change it on the Home screen. Every order belongs to the branch it was placed at, and new-order alerts name the branch. Managers get alerts only for their branch.

## Invoices and branch reports

- **Receipt**: *Orders → 🖨 Print* on any row, for new or old orders. Choose **80 mm receipt** or **A4** (remembered on that computer), check the preview, then *Print / Save as PDF*. It has the order's branch details, items, discount, delivery charge, total and *Paid* or *Payment Pending*. For a thermal printer, pick it in the print window and set margins to *None* and scale to *100%*.
- **Invoice**: open any order → *🖨 Print invoice*. It shows the branch name, ID, address and phone, the customer and delivery address, the items, the total and the payment (cash or UPI on delivery, paid or due). Use the browser's *Save as PDF* to send it. Customers see the same invoice in the app (*Order details → View invoice*) and can share it.
- **Reports → 🏬 Branches**: for any date range, one column per branch plus *All branches*:
  - Sales: gross and delivered sales, average order, delivery charges.
  - Orders: placed, delivered, cancelled, open.
  - Deliveries: immediate vs scheduled, out for delivery now, average time from order to delivery.
  - Payments: cash collected, UPI collected, payment due.
  - Inventory now: products, low stock, out of stock, stock value.

  *Export CSV* downloads the same table. Branch managers see only their branch.

## Admin in the Mohana Mart app (phone)

The Mohana Mart app has a separate admin login, so you can run the store from your phone.

1. Open Mohana Mart. On the login screen tap **🔐 Store admin? Log in here** (below the customer login).
2. Sign in with the admin email and password (the same ones as the web dashboard).
3. Allow notifications when asked. While you are logged in, **every new order, cancellation and low/out-of-stock alert arrives on the phone as a notification**, even when the app is closed. Tap one to open the order or the stock list.

| Tab | What you can do |
|---|---|
| 📊 Dashboard | Today's sales and orders, new orders, orders to deliver, payment due, low/out of stock, customers. Tap a tile to jump to that list. Recent orders and items running low. |
| 🧾 Orders | Filter: New, To deliver, Payment due, Delivered, Cancelled, All. Search by order no., name or mobile. Open an order to move it to Confirmed → Preparing → Out for delivery → Delivered, record payment (Cash or UPI), cancel it, call the customer or open the address in Maps. |
| 📦 Stock | All / Low stock / Out of stock, search by name or barcode. One row per product per branch. Tap a row to add, remove or set that branch's stock. |
| 🏬 Branch chips | Super Admin: tap *All* or a branch at the top of Dashboard, Orders and Stock. Managers always see their own branch. |
| ⚙️ More | Open the full web dashboard (products, photos, offers, delivery slots, reports, settings), change password, log out. |

Dashboard, Orders, Stock and an open order refresh every 30 seconds while on screen, when you return to the app, and on pull-down. The time of the last refresh is shown at the top of each list. Logging out stops alerts on that phone. A phone gets alerts for one person only: if a customer logs in on it afterwards, the admin alerts stop there.

## First-time setup (15 minutes)

1. **Settings**: store name, phone, **UPI ID** (shown to customers who pay by UPI), opening/closing time, delivery charges, free-delivery threshold, minimum order, immediate-delivery ETA, serviceable PIN codes, and *Return to Home after* (default 5 minutes): a customer who leaves the app that long comes back to the Home page, still logged in and with their cart. Change the admin password at the bottom.
2. **Delivery**: review time slots (label, time, maximum orders per slot). Block holidays under *Holidays / no-delivery dates*.
3. **Categories**: rename or add aisles; pick an emoji or upload an image and a tile colour.
4. **Products**: edit sample products or add your own: name, category, unit (e.g. `1 kg`), selling price, MRP, stock, low-stock alert level, max per order, image (upload a square JPG/PNG under 5 MB), *Featured* and *Visible* switches.
5. **Offers**: the colourful banners at the top of the app's home screen. Link each one to a category.
   - **Notify customers**: when you add or edit an offer, *🔔 Notify all customers when I save* is ticked. Saving sends a phone notification and shows a pop-up in the app; tapping either opens the offer's products (its category, or every discounted product when no category is chosen). Untick it for small fixes such as spelling.
   - An offer for one branch goes only to that branch's customers. Inactive offers are never sent.
   - *🔔 Notify* on an offer card sends it again without editing. The card shows when it was last sent.
   - The pop-up appears once per customer, for up to 3 days. Customers can switch offers off in the app (*Account → Offer notifications*); order updates still arrive.
   - Phone notifications need Firebase set up once (see STORE_RELEASE_KT.md §4). The pop-up inside the app works without it.
6. Allow **browser notifications** when asked, and keep the dashboard open on the counter PC/tablet during store hours.

## When a new order arrives

You hear a chime, see a green toast and a browser notification, and the 🔔 count goes up.

1. Click **View** (or open *Orders → Pending*).
2. Check items, address and the customer's delivery choice:
   - ⚡ **Immediate**: deliver within the shown ETA.
   - 📅 **Regular**: deliver on the chosen date/slot.
3. Click **Mark Confirmed**. The customer gets a push notification.
4. While packing: **Mark Preparing**. When the rider leaves: **Mark Out for Delivery** (the push reminds the customer of the amount to keep ready).
5. After handing over: **Mark Delivered**.
6. Collect payment, choose **Cash (COD)** or **UPI** (optionally enter the UPI reference) and click **Mark as Paid**.

Need to change the time? **Reschedule delivery** in the order. Can't fulfil it? **Cancel order** with a reason; stock goes back automatically and the customer is notified.

## Delivery board

*Delivery* lists active orders for a day, grouped into Immediate and each slot, with one-tap **Mark next status** buttons and click-to-call. Tick *All upcoming* to see future days. The availability strip shows how many bookings remain in each slot.

## Live delivery tracking

1. **Add delivery partners once**: *Staff → + Add login*, role **Delivery partner**, their branch, mobile number, email and a password. They log in on the Mohana Mart app under *Store staff or delivery partner? Log in here*. Customers can call the mobile number while their order is on the way; leave it empty to hide it.
2. **Assign**: open an order (dashboard or app) or use the *Delivery* board and pick the partner. Super Admins can do this for every branch, managers for their own. The partner gets a notification.
3. **On the way**: the partner opens the order in the app and taps **Start delivery**, or you mark it *Out for Delivery*. The customer sees **Track Delivery** with the live map, arrival time, distance and the partner's name.
4. **Follow it**: *Live Deliveries* shows every order that is out on a map, with its branch, order ID, status, partner and arrival time. You can call the customer, change the partner, or mark it delivered or cancelled there.
5. **Finish**: the partner taps **Mark delivered** and chooses cash or UPI. Location sharing stops by itself after their last order.

Good to know:
- The partner must allow location and keep the app installed and logged in. If the phone has no signal, everyone sees *Location not available* with the time of the last update.
- Distance and arrival time need the customer's door on the map. Customers mark it once from Track Delivery, their order or their profile. Without it the map still shows the partner, and the partner can tap *Tell the customer I'm nearby*.
- The arrival time is an estimate from distance, not from traffic.
- Orders without a partner work as before, without a map.

## Inventory

- Stock decreases automatically when an order is placed and increases if it is cancelled.
- *Inventory → Low stock / Out of stock* tabs; **+10** for quick restock; **Adjust…** to add a supplier delivery, remove damaged items, or set an exact count after a stock-take.
- Low-stock and out-of-stock alerts appear in the 🔔 panel.
- **Barcodes**: the Barcode column shows each product's code. Search by name or barcode.
- *Stock movement log* shows every change with reason and reference.

### Inventory Sync from Excel (Super Admin)

Updates the stock of every branch from one file, for example once an hour. Open **Inventory Sync** in the menu.

1. **Download Excel Template**: lists every product that has a barcode, at every branch. Fill in **Quantity**. Your own file works too if it has these four column headings: **Branch Name, Barcode, Product Name, Quantity**. They can be in any order, with any number of other columns, which are ignored. The names must match (capitals and spaces don't matter): a column called "Stock" or "Qty" is not read as Quantity.
2. **Upload Excel File** (.xlsx, .xls or .csv, up to 5 MB and 20,000 rows). Nothing changes yet.
3. **Check the preview**: current stock, new stock and the action for each row. Rows under **To review** are skipped: unknown branch or barcode, missing or wrong quantity, or the same product twice for one branch. **Error report** downloads them with the reason.
4. **Confirm & Sync**. Customers with the app open see the new stock within seconds.

Good to know:
- The quantity in the file **replaces** the stock in the app. If app orders are not in your billing system's count yet, take them off first, or those items can be sold twice.
- Quantity 0 makes the product Out of Stock at that branch only. Products not in the file, and all names, prices and photos, stay as they are.
- A row needs the product's barcode, so add barcodes in *Products → Edit* first. The branch name must match *Branches* (capital letters don't matter); the branch ID, such as BR001, also works.
- Keep the Barcode column as **Text** in Excel. Otherwise Excel can drop leading zeros or shorten long numbers; such rows are flagged.
- A preview can be confirmed for one hour, and only the newest upload.
- **Sync history** lists every upload, and the dashboard shows the **Last Successful Sync**.

## Payments to reconcile

The dashboard warns when delivered orders are still *payment pending*. Use *Orders → Payment pending* to find and mark them.

## Reports

*Reports → Sales*: daily, weekly or monthly; gross sales, delivered sales, collected (cash vs UPI), cancellations, delivery fees, average order value, top products and category split. Use **Export CSV** for Excel/Tally.
*Reports → Inventory*: stock value, units sold and restocked in the last 30 days, and days of cover per product.

## Customers

Search by name, mobile, city or PIN. Open a customer to see their address and full order history, or disable an abusive account.
