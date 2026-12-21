#!/usr/bin/env bash
# One-time (and repeatable) production setup on a fresh Ubuntu 24.04 server, run as root.
# Usually started by deploy/deploy.sh from your computer, which first copies the code to /opt/mpmart.
#
#   DOMAIN=api.mpmart.in ADMIN_EMAIL=you@example.com bash /opt/mpmart/deploy/setup-server.sh
#
# What it does: firewall, swap, Docker, Caddy (automatic HTTPS), production .env with random secrets,
# builds and starts the app, and a daily database backup kept for 14 days.
# Safe to re-run for updates: existing secrets, data and backups are kept.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN, e.g. DOMAIN=api.mpmart.in}"
: "${ADMIN_EMAIL:?Set ADMIN_EMAIL to the Super Admin login email}"
APP_DIR=/opt/mpmart
ENV_FILE="$APP_DIR/backend/.env"
export DEBIAN_FRONTEND=noninteractive

echo "==> System packages"
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 caddy ufw sqlite3 >/dev/null
systemctl enable --now docker >/dev/null

echo "==> Firewall: only SSH, HTTP and HTTPS are open"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "==> Swap (helps a 1 GB server build the app)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Production settings"
NEW_ADMIN_PASSWORD=""
if [ ! -f "$ENV_FILE" ]; then
  JWT_SECRET=$(openssl rand -hex 48)
  NEW_ADMIN_PASSWORD="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)A1!"
  cat > "$ENV_FILE" <<EOF
PORT=4000
NODE_ENV=production
CORS_ORIGINS=https://$DOMAIN
PUBLIC_URL=https://$DOMAIN
JWT_SECRET=$JWT_SECRET
JWT_EXPIRES_IN=30d
DATA_DIR=/data
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$NEW_ADMIN_PASSWORD
ADMIN_NAME=Super Admin
EXPO_ACCESS_TOKEN=
EOF
  chmod 600 "$ENV_FILE"
fi
# Keep port 4000 on localhost only; Caddy is the public entrance.
echo "BIND_ADDR=127.0.0.1" > "$APP_DIR/.env"

echo "==> Build and start the app (first build takes a few minutes)"
cd "$APP_DIR"
docker compose up -d --build
docker image prune -f >/dev/null

echo "==> HTTPS with Caddy for $DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
    encode zstd gzip
    reverse_proxy 127.0.0.1:4000
}
EOF
systemctl reload caddy || systemctl restart caddy

echo "==> Daily backup at 02:30 server time, last 14 kept in /var/backups/mpmart"
mkdir -p /var/backups/mpmart
cat > /etc/cron.d/mpmart-backup <<'EOF'
30 2 * * * root /opt/mpmart/deploy/backup.sh >> /var/log/mpmart-backup.log 2>&1
EOF
chmod +x "$APP_DIR/deploy/backup.sh"

echo "==> Waiting for the app to answer"
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:4000/api/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS http://127.0.0.1:4000/api/health && echo

echo
echo "Mohana Mart is running. Dashboard and API: https://$DOMAIN"
if [ -n "$NEW_ADMIN_PASSWORD" ]; then
  echo "Super Admin login: $ADMIN_EMAIL"
  echo "Temporary password (shown once; change it in Settings after signing in): $NEW_ADMIN_PASSWORD"
fi
