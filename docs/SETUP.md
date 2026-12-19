# Local Setup Guide

This guide gets the full system running on a Windows, macOS or Linux development machine.

## 1. Install prerequisites

| Tool | Version | Why |
|---|---|---|
| Node.js | **22.13 or newer** (24 LTS recommended) | Backend uses the built-in `node:sqlite` database driver |
| npm | comes with Node | Package manager |
| Git | any recent | Source control |
| Expo Go app | latest, on an Android or iOS phone | Run the customer app without building it |
| (optional) Android Studio / Xcode | latest | Emulator / simulator instead of a phone |

Check: `node -v` should print `v22.13.0` or higher.

## 2. Backend API

```powershell
cd backend
copy .env.example .env        # macOS/Linux: cp .env.example .env
npm install
npm run seed
npm run dev
```

- API: <http://localhost:4000/api/health> should return `{"ok":true,...}`
- The database is a single file at `backend/data/freshmart.db`; uploaded images go to `backend/data/uploads/`.
- `npm run seed` only fills empty tables. `npm run seed:reset` wipes everything and re-seeds (refused in production).
- `npm run smoke` runs an end-to-end test (register → order → admin workflow → payment → reports → account deletion) against the running API.

### Environment variables (`backend/.env`)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 4000 | HTTP port |
| `NODE_ENV` | development | `production` enables strict checks |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated browser origins allowed to call the API (`*` = any) |
| `PUBLIC_URL` | `http://localhost:4000` | Public base URL; used to build uploaded image links |
| `JWT_SECRET` | dev value | **Must** be a long random string in production |
| `JWT_EXPIRES_IN` | 30d | Login session length |
| `DATA_DIR` | ./data | Where the database and uploads are stored |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | see file | First Super Admin, created by `npm run seed` if none exists |
| `EXPO_ACCESS_TOKEN` | empty | Only if you enable "enhanced push security" in Expo |

## 3. Admin dashboard

```powershell
cd admin
npm install
npm run dev
```

Open <http://localhost:5173> and sign in with the admin email and password from `backend/.env`.
In development, Vite proxies `/api`, `/uploads` and `/socket.io` to the backend, so no extra config is needed.

`npm run build` creates `admin/dist/`. When that folder exists, the backend serves the dashboard itself at <http://localhost:4000>, so a single server runs everything.

Allow browser notifications when prompted so new orders pop up even when the tab is in the background.

## 4. Customer mobile app

```powershell
cd mobile
npm install
npx expo start
```

- Scan the QR code with **Expo Go** (Android) or the iPhone **Camera** app.
- The phone must be on the **same Wi-Fi** as the computer. The app automatically calls the API at `http://<your-computer-LAN-IP>:4000`.
- If the phone can't reach the API: allow Node.js through the Windows Firewall (private networks), or set an explicit URL:
  ```powershell
  # mobile/.env
  EXPO_PUBLIC_API_URL=http://192.168.1.25:4000
  ```
  then restart `npx expo start -c`.
- Android emulator: `npx expo start --android`. iOS simulator (macOS only): `npx expo start --ios`.
- Push notifications need a real device **and** an EAS project ID (see [STORE_RELEASE_KT.md](STORE_RELEASE_KT.md)). Everything else works in Expo Go.

Useful commands:

| Command | Purpose |
|---|---|
| `npx expo-doctor` | Checks dependency versions and config (should report 20/20 passed) |
| `npx expo install --fix` | Aligns library versions with the Expo SDK |
| `npx expo export --platform android` | Bundles the JS to verify it compiles |
| `node scripts/generate-assets.js` | Regenerates the placeholder icon/splash images |

## 5. Try the full flow

1. Open the admin dashboard and keep it visible.
2. In the mobile app, log in as `9876543210` / `Demo@123` (or register).
3. Add products → **Checkout** → choose **Immediate** or **Regular** (date + slot) → choose **Cash** or **UPI** → **Confirm order**.
4. The dashboard plays a sound, shows a toast and the bell badge increases.
5. Open the order → *Mark Confirmed → Preparing → Out for Delivery → Delivered*, then **Mark as Paid** (Cash/UPI).
6. The customer app shows the updated timeline (and a push notification on a real device build).

## Troubleshooting

| Problem | Fix |
|---|---|
| `Error: No such built-in module: node:sqlite` | Upgrade Node to 22.13+ |
| Admin shows "Session expired" in a loop | Clear site data / localStorage; check `JWT_SECRET` didn't change |
| Phone app shows "Cannot reach the store" | Same Wi-Fi? Firewall? Set `EXPO_PUBLIC_API_URL` to your PC's IP |
| CORS error in browser when the dashboard is hosted separately | Add its origin to `CORS_ORIGINS` and build admin with `VITE_API_URL` |
| Immediate delivery "not available" | Outside store hours or disabled. Change in *Settings* |
| No regular slots | All slots full/closed or past the cut-off. Adjust in *Delivery* |
