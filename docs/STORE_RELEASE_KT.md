# KT: Publishing the Mohana Mart App to Google Play and the Apple App Store

**Audience:** the developer or release manager who will take this project live.
**Outcome:** the customer app (`mobile/`) published on the Google Play Store and Apple App Store, talking to the production API.
**Tooling:** Expo Application Services (**EAS**) builds and submits both apps in the cloud. **You do not need a Mac or Xcode** to publish the iOS app.

> Store rules and console screens change often. Where this guide quotes a limit or fee, confirm it on the official page linked in that section before you rely on it.

---

## 0. The release pipeline at a glance

```
 ┌──────────────┐   ┌──────────────────┐   ┌───────────────┐   ┌──────────────────┐   ┌──────────────┐
 │ 1. Backend   │──►│ 2. Configure app │──►│ 3. eas build  │──►│ 4. eas submit /  │──►│ 5. Store     │
 │ live on HTTPS│   │ IDs, icons, URL  │   │ .aab  /  .ipa │   │ upload to stores │   │ review → live│
 └──────────────┘   └──────────────────┘   └───────────────┘   └──────────────────┘   └──────────────┘
                                                  ▲                     │
                                                  └── test via internal testing / TestFlight
```

Order of work: **accounts (start first, approval takes days)** → backend deployed → app configured → test builds → store listings → production builds → submit → review.

---

## 1. Accounts you need

| Account | Cost (verify current price) | Who should own it | Lead time | Link |
|---|---|---|---|---|
| **Google Play Console** developer account | US$25 one-time | The business (use an **Organization** account if you have a registered company) | 1–7 days for identity verification | <https://play.google.com/console/signup> |
| **Apple Developer Program** | US$99 / year | The business (Organization enrolment needs a free **D-U-N-S number**) | 1–3 days (individual); 1–2 weeks (organization incl. D-U-N-S) | <https://developer.apple.com/programs/enroll/> |
| **Expo** account (EAS) | Free tier works; paid plans build faster | The business; invite developers as members | Instant | <https://expo.dev/signup> |
| **Firebase** project (Android push) | Free | Same Google account as Play Console | Instant | <https://console.firebase.google.com> |
| Domain + hosting for the API | Varies | The business | Same day | see [DEPLOYMENT.md](DEPLOYMENT.md) |

Important points:
- **Register accounts in the business's name, not a freelancer's.** Moving an app between developer accounts later is slow.
- **Google Play, personal accounts:** new personal developer accounts must run a **closed test with at least 12 testers for 14 days in a row** before they can apply for production access. Organization accounts are exempt. Plan for this or register as an organization. (<https://support.google.com/googleplay/android-developer/answer/14151465>)
- **Apple Organization enrolment:** look up or request your D-U-N-S number first (<https://developer.apple.com/enroll/duns-lookup/>). The legal entity name becomes the seller name on the App Store.

---

## 2. Collect this before you start

| Item | Example / notes |
|---|---|
| Final **app name** (≤30 chars) | `Mohana Mart` (set in `mobile/app.json`). Search both stores and check trademarks for the name before the first upload. |
| **Bundle ID / package name** (permanent, cannot change after the first upload) | `in.yourcompany.mpmart` (reverse domain you own) |
| Production **API URL** (HTTPS) | `https://api.yourdomain.in` |
| **Privacy policy URL** | `https://api.yourdomain.in/privacy` (fill in `backend/public/privacy.html`) |
| **Account deletion URL** | `https://api.yourdomain.in/account-deletion` |
| Support email + phone + website | Shown on store listings |
| App icon 1024×1024 PNG (no transparency, no rounded corners) | Replace `mobile/assets/icon.png` |
| Android adaptive icon foreground 1024×1024 (transparent, logo within the centre 66%) | `mobile/assets/adaptive-icon.png` |
| Splash logo (transparent PNG) | `mobile/assets/splash-icon.png` |
| Notification icon 96×96, **white on transparent** | `mobile/assets/notification-icon.png` |
| Real product photos | Strongly recommended before review. Upload them in the admin dashboard. |
| Screenshots (see §8) | Take them from a production-like build with real products |
| Reviewer demo account | A real customer login on the production backend (§8.4) |

---

## 3. One-time project configuration

All commands run in `mobile/`.

### 3.1 Install the EAS CLI and log in
```powershell
npm install -g eas-cli
eas login
eas whoami
```

### 3.2 Set the identity in `mobile/app.json`
Change these fields:
```jsonc
{
  "expo": {
    "name": "Mohana Mart",                       // name under the icon
    "slug": "freshmart-supermarket",           // Expo project slug (linked to the EAS project; do not change)
    "scheme": "mpmart",
    "version": "1.0.0",                        // user-visible version
    "ios":     { "bundleIdentifier": "in.yourcompany.mpmart" },
    "android": { "package":          "in.yourcompany.mpmart" }
  }
}
```
Use the **same** ID for iOS and Android so it's easier to manage. **Never change it after the first store upload.**

### 3.3 Link the Expo project (creates the projectId used for builds and push)
```powershell
eas init
```
This writes `extra.eas.projectId` into `app.json`. Commit that change.

### 3.4 Point the app at the production API
`mobile/eas.json` sets `EXPO_PUBLIC_API_URL` per build profile. Replace `https://api.your-domain.in` in the **preview** and **production** profiles with your real HTTPS URL. Check it in a browser first: `<URL>/api/health` must return `{"ok":true}`.

### 3.5 Replace the placeholder artwork
Replace the files in `mobile/assets/` (see §2 for sizes) and keep the same file names. `node scripts/generate-assets.js` regenerates the placeholders if needed.

### 3.6 Verify
```powershell
npx expo-doctor            # expect: 20/20 checks passed
npx expo config --type public   # prints the resolved config, check IDs and URL
```

---

## 4. Push notification credentials

The app registers an Expo push token after login, and the backend sends order-status pushes through Expo. Each platform needs its own credentials, stored on EAS.

### 4.1 iOS (APNs): automatic
During the first `eas build -p ios`, answer **Yes** when EAS offers to create an **Apple Push Notifications service key**. Nothing else is needed.

### 4.2 Android (Firebase Cloud Messaging V1)
1. Firebase console → **Add project** → add an **Android app** with your exact package name → download **`google-services.json`**.
2. Give it to EAS as a secret file (it is git-ignored on purpose):
   ```powershell
   eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment production --environment preview
   ```
   `mobile/app.config.js` picks it up automatically at build time. (EAS CLI flags change between versions; run `eas env:create --help` if the command is rejected.)
3. Firebase console → Project settings → **Service accounts** → *Generate new private key* (JSON).
4. Upload that key to EAS so Expo can send FCM V1 pushes:
   ```powershell
   eas credentials -p android
   # → production → Google Service Account → Manage your Google Service Account Key for Push Notifications (FCM V1) → upload the JSON
   ```
Guide: <https://docs.expo.dev/push-notifications/fcm-credentials/>

**Offer notifications.** Offers are promotional. Apple (guideline 4.5.4) allows promotional pushes only if customers have agreed to them in the app and can switch them off. The switch exists (*Account → Offer notifications*) but is on by default, so add an "I'd like offers" choice before submitting to the App Store.

### 4.3 Test a push
Install a build (not Expo Go), log in, then change the order's status in the admin dashboard. You can also send a test with <https://expo.dev/notifications> using the token stored in the `users.push_token` column.

---

## 5. Building with EAS

Build profiles live in `mobile/eas.json`:

| Profile | Output | Use |
|---|---|---|
| `preview` | Android **APK** (installable directly), iOS ad-hoc build | Share with the team / client for testing |
| `production` | Android **AAB**, iOS **IPA** (store builds); version codes auto-increment | Store submission |

```powershell
# test builds
eas build -p android --profile preview
eas build -p ios --profile preview          # first: eas device:create to register test iPhones

# store builds
eas build -p android --profile production
eas build -p ios --profile production
eas build -p all --profile production       # both at once
```

On the **first** build, EAS asks to:
- **Android:** *Generate a new Android Keystore?* → **Yes**. EAS stores it securely.
- **iOS:** log in with the Apple Developer account → let EAS create the **Distribution Certificate**, **Provisioning Profile** and **Push key**.

Builds take about 10–30 minutes (longer in the free-tier queue). Download links appear in the terminal and on <https://expo.dev>.

**Back up the Android keystore now:** `eas credentials -p android` → *Keystore* → *Download*. Store it and its passwords in the company password manager (see §10).

Versioning: `eas.json` uses `"appVersionSource": "remote"` and `autoIncrement`, so EAS bumps the Android `versionCode` and iOS `buildNumber` on every production build. You only change `"version"` in `app.json` (e.g. `1.0.0` → `1.1.0`) for user-visible releases.

---

## 6. Google Play Store: step by step

Console: <https://play.google.com/console>

### 6.1 Create the app
*All apps → Create app* → App name, default language **English (India)**, **App**, **Free**, accept the declarations.

### 6.2 Complete "Set up your app" (Dashboard checklist)
| Section | What to enter for Mohana Mart |
|---|---|
| **App access** | *All or some functionality is restricted* → add the reviewer demo login (mobile + password) and instructions (§8.4) |
| **Ads** | No, the app does not contain ads |
| **Content rating** | Fill in the IARC questionnaire: category *Shopping / commerce*, no violence etc. Expected rating: Everyone / 3+ |
| **Target audience** | 18+ (or 13+). Not designed for children |
| **News app** | No |
| **Data safety** | See §8.3 for answers |
| **Government app** | No |
| **Financial features** | None (payment happens offline at delivery) |
| **Health** | No |
| **Privacy policy** | `https://api.yourdomain.in/privacy` |
| **Account deletion** (inside Data safety) | In-app path *Account → Delete account* + URL `https://api.yourdomain.in/account-deletion` |

### 6.3 Store listing (*Grow → Store presence → Main store listing*)
- App name (≤30), short description (≤80), full description (≤4000). Ready-to-paste text is in §8.1.
- **App icon** 512×512 PNG (32-bit, ≤1 MB)
- **Feature graphic** 1024×500 PNG/JPG
- **Phone screenshots**: 2–8, portrait 9:16, each side 320–3840 px (e.g. 1080×1920)
- Category: **Shopping** (or *Food & Drink*); contact email, phone, website
- Requirements: <https://support.google.com/googleplay/android-developer/answer/9866151>

### 6.4 Upload the first build (manually, required once)
Google only accepts API uploads after the first AAB has been uploaded by hand:
1. Download the production `.aab` from expo.dev.
2. *Test and release → Testing → Internal testing → Create new release*.
3. **Play App Signing**: accept *Use Google-generated key* (recommended). The EAS keystore becomes your *upload key*.
4. Upload the `.aab`, add release notes, *Save → Review release → Start rollout to Internal testing*.
5. *Testers* tab → create an email list → share the opt-in link. Testers install from the Play Store.

### 6.5 Automate later uploads with `eas submit`
1. Google Cloud console → create a **service account** → create a JSON key. (Guide: <https://github.com/expo/fyi/blob/main/creating-google-service-account.md>)
2. Play Console → *Users and permissions* → *Invite new user* → service account email → grant release permissions for this app.
3. Save the key as `mobile/secrets/play-service-account.json` (git-ignored). The path is already in `eas.json → submit.production.android`.
4. Submit:
   ```powershell
   eas submit -p android --profile production --latest
   ```
   This goes to the **internal** track as a **draft** (see `eas.json`). Promote it in the console.

### 6.6 Closed testing (personal accounts) → Production
- Personal accounts: *Closed testing* → create a track → add **≥12 testers** who opt in and keep the app installed for **14 days** → then *Dashboard → Apply for production* and answer the questionnaire.
- Organization accounts can go straight to *Production → Create new release*.
- Choose **countries** (India, or more) → **staged rollout** (start at 20%, then 50%, then 100%) → *Send for review*.
- First review usually takes a few days and can take longer. You get email when it's approved.

---

## 7. Apple App Store: step by step

Consoles: <https://developer.apple.com/account> and <https://appstoreconnect.apple.com>

### 7.1 Create the App Store Connect record
*Apps → + → New App*:
- Platform **iOS**, Name (≤30), Primary language **English (India)** or English (U.S.)
- **Bundle ID**: select the one EAS registered during the first iOS build (or register it under *Certificates, IDs & Profiles → Identifiers*)
- **SKU**: any internal code, e.g. `MPMART001`
- Copy the **Apple ID** number of the app (App Information page) into `mobile/eas.json → submit.production.ios.ascAppId`, and your **Team ID** (Membership page) into `appleTeamId`.

### 7.2 Upload the build
```powershell
eas build -p ios --profile production
eas submit -p ios --profile production --latest
```
EAS can create an **App Store Connect API key** for you when asked, or sign in with the Apple ID. Processing takes 5–30 minutes. The build then appears under **TestFlight**.

`app.json` already declares `ITSAppUsesNonExemptEncryption: false` (the app only uses HTTPS), so no export-compliance questions block the build.

### 7.3 TestFlight
- **Internal testing**: up to 100 App Store Connect users, available immediately.
- **External testing**: up to 10,000 testers by email or public link. The first build needs a short Beta App Review.
- Test the full flow against **production**: register, order with both delivery types, cancel, admin status updates, push notifications, delete account.

### 7.4 App Store listing (*App Store* tab → version 1.0)
| Field | Value |
|---|---|
| Screenshots | **iPhone 6.9"** display: 1320×2868 or 1290×2796 portrait, 1–10 images. (The app is phone-only, `supportsTablet: false`, so iPad screenshots are not needed.) |
| Promotional text (170), Description (4000), Keywords (100 chars, comma-separated) | §8.1 |
| Support URL, Marketing URL (optional) | your website / support page |
| Version, Copyright | `1.0.0`, `2026 Your Legal Name` |
| Build | select the TestFlight build |
| **App Review Information** | demo mobile + password, contact name/phone/email, notes (§8.4) |

### 7.5 App Information & Privacy
- **Category**: Primary *Shopping*, Secondary *Food & Drink*
- **Age rating** questionnaire: all *None* → 4+
- **App Privacy** → *Get started*: answers in §8.3; **Privacy Policy URL** = `/privacy`
- **Pricing and Availability**: Free; choose countries (India, …)

### 7.6 Submit
*Add for Review → Submit*. Reviews usually finish in 1–2 days. Choose **manual release** if you want to pick the launch moment, or automatic release after approval.

---

## 8. Store content kit (ready to paste, edit the brackets)

### 8.1 Listing text
**App name:** `Mohana Mart – Grocery Delivery` (adjust to your brand; ≤30 chars)

**Short description (Play, ≤80):**
`Fresh groceries delivered fast. Pay cash or UPI on delivery.`

**Promotional text (Apple, ≤170):**
`Fruits, vegetables, dairy, staples and more from [Store Name], delivered in minutes or at a time you choose. Pay by cash or UPI at your door.`

**Full description:**
```
[Store Name] brings your neighbourhood supermarket to your phone.

SHOP EASILY
• Fresh fruits & vegetables, dairy & eggs, bakery, rice, atta & dals, oils & masalas, snacks, beverages, personal care and household essentials
• Search, filter by price and offers, and see what's in stock
• Big, clear buttons designed for every age

DELIVERY YOUR WAY
• Immediate Delivery: get your order as soon as possible
• Regular Delivery: choose a date and time slot that suits you
• Free delivery on regular orders above ₹[499]

PAY ON DELIVERY
• Cash or UPI when your order arrives. No card details needed in the app.

TRACK EVERY ORDER
• Unique order ID, live status from Confirmed to Delivered
• Notifications at every step
• Order history and one-tap reorder

Delivering in: [areas / PIN codes]
Questions? Call [phone] or email [email].
```

**Keywords (Apple, 100 chars):** `grocery,supermarket,vegetables,fruits,milk,delivery,kirana,daily needs,cod,upi,[city]`

### 8.2 Screenshot plan (6 shots)
1. Home: offers banner + categories ("Your supermarket, in your pocket")
2. Category/search results with product cards ("Fresh picks at the best prices")
3. Product detail ("See price, offer and stock")
4. Checkout popup: Immediate vs Regular ("Deliver now or pick a slot")
5. Order summary with COD/UPI ("Pay cash or UPI at your door")
6. Order tracking timeline ("Track every step")

Take them on a real device or emulator running a **production-like build with real product photos**. Android: 1080×1920+; iPhone 6.9": 1320×2868. Adding a short caption above each phone frame improves conversion (Canva/Figma templates work well).

### 8.3 Privacy answers (based on what the code actually collects)
| Data | Collected? | Purpose | Linked to user | Shared with third parties | Optional |
|---|---|---|---|---|---|
| Name | Yes | App functionality (account, delivery) | Yes | No* | No |
| Phone number | Yes | App functionality, customer support | Yes | No* | No |
| Physical address | Yes | App functionality (delivery) | Yes | No* | No |
| Date of birth | Yes | App functionality (profile) | Yes | No | **Yes** |
| Purchase history (orders) | Yes | App functionality | Yes | No | No |
| Device ID / push token | Yes | App functionality (notifications) | Yes | No | Yes (user can deny notifications) |
| Approximate location | Yes (only if allowed, while the app is open) | App functionality (suggest the nearest branch) | Yes | No | **Yes** (customer can deny and pick a branch) |
| Precise location | Yes: the door a customer marks on the map (kept with the address), and a delivery partner's position while an order is on the way (latest position only, erased after delivery) | App functionality (delivery and live tracking) | Yes | No* | **Yes** for customers |
| Payment info (cards/bank) | **No** | Payment happens offline at delivery | n/a | n/a | n/a |
| Analytics / ads / tracking | **No** | n/a | n/a | n/a | n/a |

\*Delivery staff are the store's own staff (service provider), which Google does not count as "sharing". If you use a third-party delivery partner, declare it.
- Google Data safety: *Data is encrypted in transit* → **Yes**. *Users can request deletion* → **Yes** (in-app + URL).
- Apple App Privacy: *Used to track you* → **No** for everything. Categories: Contact Info (Name, Phone, Physical Address), Location (Precise and Coarse Location), Purchases, Identifiers (Device ID for push), Other (DOB). All *Linked to identity*, purpose *App Functionality*.

**Location permission (branches, door on the map, live delivery tracking).** The app asks once, while in use only, with this text (set in `mobile/app.json` → `expo-location`): *"Mohana Mart uses your location to find the nearest branch and to mark your delivery address on the map. For delivery partners, it shows customers where their order is while it is on the way."* Android's background location permission is blocked. Apple reviewers check that the app still works when location is refused: it does, the branch is then suggested from the delivery PIN code and can be picked by hand. Google Play needs no *background location* declaration, but it does need the **foreground service** one: *App content → Foreground service permissions → Location*, reason: *"A delivery partner taps Start delivery; customers then follow the order on a map. A permanent notification shows while it runs and it stops when the order is delivered."* Google asks for a short screen recording of that. Apple asks why the app uses the *location* background mode: give the same reason and the delivery partner demo login.

**Branch map.** The branch picker's Map tab draws OpenStreetMap tiles (no API key, nothing about the customer is sent beyond the map area being viewed). OpenStreetMap's free tile server is meant for light use; if the app gets heavy traffic, switch the tile URL in `mobile/src/components/BranchMap.js` to a paid provider (e.g. MapTiler, Stadia or Google Maps tiles) and keep the attribution.

### 8.4 Notes for reviewers (both stores)
```
Demo customer account (production server):
Mobile: [98XXXXXXXX]   Password: [ReviewPass#2026]

How to test:
1. Log in with the account above (or register a new account with any 10-digit Indian mobile number).
2. Add items to the cart and tap Checkout.
3. Choose Immediate Delivery or Regular Delivery (pick a date and slot), choose Cash or UPI (paid at delivery), then Confirm order.
4. Order status updates are made by store staff from our admin dashboard; the order appears under the Orders tab.

Live tracking (delivery partner): on the login screen tap "Store staff or delivery partner? Log in here".
Email: [partner@yourdomain.in]   Password: [ReviewPass#2026]
Open the assigned order and tap Start delivery. Location is shared, also with the screen locked, only until Mark delivered.

Payment: no in-app payments. Customers pay for physical groceries in cash or UPI when the order is delivered.
Account deletion: Account tab → Delete account.
Immediate delivery is available during store hours ([07:00–22:00] IST); outside hours please use Regular Delivery.
```
Create the demo delivery partner under *Staff* and assign the demo customer's order to them. Create this demo account on the **production** backend before submitting, make sure it has a deliverable PIN code, and don't delete it. Reviewers in other time zones may test at night, which is why the notes explain the hours. You can also temporarily widen the hours in *Settings* during review.

---

## 9. Shipping updates

| Change | What to do |
|---|---|
| Products, prices, stock, offers, slots, charges | **Nothing to publish.** Change it in the admin dashboard; the app loads it live. |
| Backend code | Redeploy the server ([DEPLOYMENT.md](DEPLOYMENT.md)). Keep API changes backward-compatible, because old app versions stay installed for months. |
| Mobile code / UI | 1. Bump `version` in `app.json` (e.g. `1.0.0` → `1.0.1`) 2. `eas build -p all --profile production` 3. `eas submit -p android --latest` and `eas submit -p ios --latest` 4. Promote/rollout in Play Console, *Add for Review* in App Store Connect |
| New native library or Expo SDK upgrade | Same as above, plus `npx expo install --fix` and full regression testing |

Optional: add **EAS Update** (`npx expo install expo-updates && eas update:configure`) to push JavaScript-only fixes over the air without store review. Store rules still apply to what you change this way.

Keep Expo SDK up to date about once a year (<https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/>), because both stores raise their minimum target SDK every year. Google Play's current target-API requirement: <https://developer.android.com/google/play/requirements/target-sdk>.

---

## 10. Credentials & handover register

Store all of these in the **company password manager** (Bitwarden / 1Password), never in git or chat:

| Secret | Where it lives | Notes |
|---|---|---|
| Google Play Console owner login | Business Google account | Turn on 2-step verification; add a second admin |
| Apple ID (Account Holder) | Business Apple ID | 2FA on a company phone; add an Admin user |
| Expo account owner | expo.dev | Add developers as members, not by sharing the password |
| Android upload keystore + passwords | EAS (download a backup) | If lost: request an upload-key reset in Play Console (Play App Signing) |
| iOS distribution cert / provisioning / APNs key | EAS + Apple portal | Can be regenerated with `eas credentials` |
| `google-services.json` | EAS env var `GOOGLE_SERVICES_JSON` | |
| FCM V1 service account key | EAS credentials | |
| Play API service account key | `mobile/secrets/` (local only) | Used by `eas submit` |
| App Store Connect API key (.p8) | EAS | Created during `eas submit` |
| Server `.env` (`JWT_SECRET`, admin password) | Server only | Rotating `JWT_SECRET` logs everyone out |
| Domain registrar / DNS / hosting logins | Provider | |
| Reviewer demo account | Production DB | Keep it active |

---

## 11. Common rejection reasons (and how this project handles them)

| Risk | Store | Status / action |
|---|---|---|
| No in-app **account deletion** | Both | ✅ Implemented: *Account → Delete account* + `/account-deletion` page |
| Missing / placeholder **privacy policy** | Both | ⚠️ Fill in `backend/public/privacy.html` brackets and host it |
| Reviewer can't log in / backend down / HTTP not HTTPS | Both | ⚠️ Provide the demo account; deploy on HTTPS; keep the server up during review |
| **Placeholder content** (emoji product images, "lorem", test data) | Apple 2.1 / 4.0 | ⚠️ Upload real product photos and real store details before submitting |
| "Requires login before seeing anything" | Apple 5.1.1 | Usually accepted for delivery apps because ordering needs an address. If Apple objects, reply that an account is needed for order tracking and delivery; a guest browsing mode can be added if they insist |
| Asking for permissions without context | Apple 5.1.1 | Only notification permission is requested, after login, for order updates |
| Using in-app purchase for groceries | Apple 3.1 | ✅ Not applicable: physical goods paid offline (allowed) |
| Broken flow outside store hours | Both | Reviewer notes explain Regular Delivery; consider widening hours during review |
| Wrong Data safety answers | Google | Use §8.3; update it whenever you add analytics/SDKs |
| Closed-testing requirement not met | Google (personal accounts) | 12+ testers for 14 days before production |
| Name / icon resembles another brand | Both | Choose a unique name and original icon |

---

## 12. Pre-submission QA checklist

- [ ] `eas.json` production `EXPO_PUBLIC_API_URL` = live HTTPS URL; `/api/health` OK
- [ ] App name, bundle ID/package, icon, splash, notification icon are final
- [ ] Register → login → logout → login works on a **fresh install**
- [ ] Browse, search, filters, add/increase/decrease/remove, cart total correct
- [ ] Checkout: Immediate (in store hours) and Regular (date + slot), delivery charge and free-delivery threshold correct, totals in ₹
- [ ] Order ID shown; order appears in admin instantly with sound/notification
- [ ] Admin: Confirmed → Preparing → Out for Delivery → Delivered; customer sees status and **receives pushes** (Android and iOS)
- [ ] Mark Paid (Cash and UPI); reports reflect it
- [ ] Customer cancel (Pending/Confirmed) restores stock
- [ ] Edit profile/address; change password; **delete account**
- [ ] Out-of-stock and low-stock behaviour; slot capacity "Full"
- [ ] No network / server down shows a friendly message
- [ ] Large-font accessibility setting still readable (Android *Font size*, iOS *Larger Text*)
- [ ] Privacy and account-deletion pages filled in and reachable
- [ ] Demo reviewer account created on production
- [ ] Screenshots and listing text final; Data safety / App Privacy answered

---

## 13. Typical timeline

| Day | Activity |
|---|---|
| 0 | Create Google Play, Apple (D-U-N-S if organization), Expo and Firebase accounts |
| 1–2 | Deploy backend on HTTPS, configure store settings and real products |
| 2–3 | Configure app IDs/artwork, `eas init`, push credentials, preview builds, internal QA |
| 3–4 | Production builds → Play internal testing + TestFlight; prepare listings and screenshots |
| 4–18 | *(Google personal accounts only)* 14-day closed test with 12+ testers |
| +1–2 | Apple review → live |
| +1–7 | Google production review → live (staged rollout) |

---

## 14. Troubleshooting

| Symptom | Fix |
|---|---|
| `eas build` fails at "Install dependencies" | Run `npx expo install --fix` and `npx expo-doctor` locally; commit `package-lock.json` |
| App opens but shows "Cannot reach the store" | Wrong `EXPO_PUBLIC_API_URL` in the build profile, or not HTTPS. Rebuild after fixing |
| No push on Android | `google-services.json` missing from the build, or FCM V1 key not uploaded to EAS (§4.2); check the user granted notification permission |
| No push on iOS | APNs key not created; rebuild with `eas build -p ios` and accept the push key; test on a real device |
| `eas submit` Android: "package not found" | First AAB must be uploaded manually (§6.4); service account needs app permissions |
| Play: "Version code already used" | Let EAS auto-increment (remote versioning), or `eas build:version:set` |
| Apple: "Missing compliance" | Already handled by `ITSAppUsesNonExemptEncryption: false` |
| Apple: build not showing in TestFlight | Wait for processing; check email for ITMS errors |

Useful references:
- EAS Build: <https://docs.expo.dev/build/introduction/>
- EAS Submit: <https://docs.expo.dev/submit/introduction/>
- Push notifications setup: <https://docs.expo.dev/push-notifications/push-notifications-setup/>
- Play Console Help: <https://support.google.com/googleplay/android-developer>
- App Store Review Guidelines: <https://developer.apple.com/app-store/review/guidelines/>
- App Store Connect Help: <https://developer.apple.com/help/app-store-connect/>
