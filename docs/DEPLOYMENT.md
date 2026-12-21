# Deployment Guide: Backend API + Admin Dashboard

The mobile apps talk to **one public HTTPS URL** (for example `https://api.mpmart.in`). The same server also hosts the admin dashboard, the privacy policy (`/privacy`) and the account-deletion page (`/account-deletion`), both of which the app stores require.

> The API **must** be on HTTPS before you publish the mobile apps. iOS blocks plain-HTTP calls by default, and Android blocks them for modern target SDKs.

## Architecture

```
 Customers' phones (Android / iOS app)  ──HTTPS──►┐
                                                  │   one Node.js process (port 4000)
 Super Admin browser (dashboard)  ──HTTPS + WSS──►├─► Express API  /api/*
                                                  │   Socket.IO    /socket.io  (live order alerts)
                                                  │   Admin SPA    /           (admin/dist)
                                                  │   Pages        /privacy, /account-deletion
                                                  │   Images       /uploads/*
                                                  └─► SQLite file + uploads on a persistent disk (DATA_DIR)
 Expo Push Service ◄── order status pushes ───────┘
```

Because the database is a single SQLite file, run **one instance** of the server with a **persistent disk**. A single supermarket's traffic (thousands of orders a day) fits this comfortably. See *Scaling later* at the end.

## Production checklist (any host)

- [ ] `NODE_ENV=production`
- [ ] `JWT_SECRET` = long random value: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- [ ] `ADMIN_EMAIL` / `ADMIN_PASSWORD` set to real values **before** the first start (the seed creates the admin once), then change the password from *Settings* after logging in
- [ ] `PUBLIC_URL=https://api.your-domain.in`
- [ ] `CORS_ORIGINS=https://api.your-domain.in` (plus any separate admin domain)
- [ ] `DATA_DIR` points at a persistent volume
- [ ] HTTPS certificate in place (Caddy, Nginx + Let's Encrypt, or the platform's built-in TLS)
- [ ] Daily backups of `DATA_DIR` (see below)
- [ ] Fill in `[BRACKETED]` placeholders in `backend/public/privacy.html` and `account-deletion.html`
- [ ] In the dashboard, *Settings*: store name, phone, UPI ID, hours, charges, serviceable PIN codes
- [ ] Replace sample products with your real catalogue (or keep and edit them)

In production, `npm run seed` does **not** create the demo customer, and `seed:reset` is refused.

---

## Quickest: one-command deploy (Ubuntu 24.04 VPS)

1. Create the server with your SSH public key (`~/.ssh/mpmart_deploy.pub`) and point a DNS **A record** (e.g. `api.mpmart.in`) at its IP.
2. From this repository on your computer (Git Bash on Windows):

   ```bash
   SERVER=<server-ip> DOMAIN=api.mpmart.in ADMIN_EMAIL=you@example.com ./deploy/deploy.sh
   ```

It copies the committed code, installs Docker and Caddy, opens only ports 22/80/443, creates a production
`.env` with a random JWT secret and admin password (printed once), starts the app on HTTPS and schedules a
daily backup (`deploy/backup.sh`, last 14 kept in `/var/backups/mpmart`). Run the same command again to update.

## Option A: Docker on a VPS (manual steps)

Works on any Ubuntu VPS (AWS Lightsail, DigitalOcean, Hetzner, Hostinger, AWS EC2 Mumbai region, etc.). 1 vCPU / 1 GB RAM is enough to start.

```bash
# on the server
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
git clone https://github.com/Umamakeshwaran/Supermarket_App.git
cd Supermarket_App
cp backend/.env.example backend/.env
nano backend/.env           # set the production values from the checklist
sudo docker compose up -d --build
sudo docker compose logs -f # should print "Mohana Mart API listening on ..."
```

The container runs the seed (safe, idempotent) and then the server. Data lives in the `mpmart-data` Docker volume.

### HTTPS with Caddy (automatic certificates)

Point a DNS **A record** (e.g. `api.mpmart.in`) at the server IP, then:

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile <<'EOF'
api.mpmart.in {
    reverse_proxy localhost:4000
}
EOF
sudo systemctl reload caddy
```

Caddy obtains and renews the Let's Encrypt certificate and proxies WebSockets automatically. Close port 4000 in the firewall so only 80/443 are public:

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

(If you use Nginx instead, include `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";` for `/socket.io`.)

### Updating

```bash
cd Supermarket_App && git pull && sudo docker compose up -d --build
```

Schema changes use `CREATE TABLE IF NOT EXISTS`, so redeploys keep your data.

## Option B: VPS without Docker (PM2)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
git clone https://github.com/Umamakeshwaran/Supermarket_App.git && cd Supermarket_App
cd admin && npm ci && npm run build && cd ..
cd backend && npm ci --omit=dev && cp .env.example .env && nano .env
npm run seed
sudo npm i -g pm2
pm2 start src/index.js --name mpmart && pm2 save && pm2 startup
```

Then add Caddy as above.

## Option C: Managed platforms (Render / Railway)

Both can build the root `Dockerfile` directly from GitHub.

**Render**: New → *Web Service* → connect the repo → Runtime **Docker** → add a **Persistent Disk** mounted at `/data` (required; without it the database is wiped on every deploy) → add the environment variables → deploy. Add your custom domain; TLS is automatic. Use a paid instance type, because disks are not available on the free tier and free instances sleep.

**Railway**: New project → Deploy from GitHub repo → it detects the Dockerfile → add a **Volume** mounted at `/data` → set variables → *Generate domain* or add a custom domain.

## Hosting the admin dashboard separately (optional)

By default the backend serves `admin/dist`. To host it on Netlify/Vercel/S3 instead:

```powershell
cd admin
$env:VITE_API_URL="https://api.mpmart.in"; npm run build
```

Deploy `admin/dist` as a single-page app (rewrite all paths to `/index.html`) and add the dashboard's origin to the backend's `CORS_ORIGINS`.

## Backups

Everything is in `DATA_DIR`: `freshmart.db` (+ `-wal`/`-shm` while running) and `uploads/`.

Safe online backup using SQLite's backup command (no downtime):

```bash
# /etc/cron.daily/mpmart-backup  (chmod +x)
#!/bin/sh
set -e
TS=$(date +%F)
VOL=$(docker volume inspect -f '{{ .Mountpoint }}' supermarket_app_mpmart-data)
mkdir -p /var/backups/mpmart
docker compose -f /root/Supermarket_App/docker-compose.yml exec -T mpmart \
  node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/freshmart.db').exec(\"VACUUM INTO '/data/backup-$TS.db'\")"
mv "$VOL/backup-$TS.db" /var/backups/mpmart/
tar czf /var/backups/mpmart/uploads-$TS.tgz -C "$VOL" uploads
find /var/backups/mpmart -mtime +30 -delete
```

Copy `/var/backups/mpmart` off the server (e.g. `rclone` to Google Drive/S3) and **test a restore** once: stop the app, replace `freshmart.db`, start the app.

## Monitoring

- Health check URL: `GET /api/health` (use it in UptimeRobot / Better Stack / the platform's health check).
- Logs: `docker compose logs -f` or `pm2 logs mpmart`.

## Scaling later

If you outgrow one server (multiple stores, very high traffic), move to PostgreSQL. The SQL is standard and isolated in `backend/src/db.js` and the route files. Then run several API instances behind a load balancer with the Socket.IO Redis adapter. You don't need this to launch.
