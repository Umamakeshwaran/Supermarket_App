#!/usr/bin/env bash
# Deploy or update Mohana Mart on your server from this computer (Git Bash, macOS or Linux).
#
#   SERVER=203.0.113.10 DOMAIN=api.mpmart.in ADMIN_EMAIL=you@example.com ./deploy/deploy.sh
#
# Copies the committed code (git archive, so .env files, data and secrets never leave this computer),
# then runs deploy/setup-server.sh on the server. Uses the SSH key ~/.ssh/mpmart_deploy by default.
set -euo pipefail
: "${SERVER:?Set SERVER to the server IP address}"
: "${DOMAIN:?Set DOMAIN, e.g. api.mpmart.in}"
: "${ADMIN_EMAIL:?Set ADMIN_EMAIL}"
KEY="${KEY:-$HOME/.ssh/mpmart_deploy}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "root@$SERVER")

cd "$(dirname "$0")/.."
echo "==> Copying code ($(git rev-parse --short HEAD)) to $SERVER"
git archive --format=tar HEAD | "${SSH[@]}" "mkdir -p /opt/mpmart && tar -x -C /opt/mpmart"
echo "==> Running server setup"
"${SSH[@]}" "DOMAIN='$DOMAIN' ADMIN_EMAIL='$ADMIN_EMAIL' bash /opt/mpmart/deploy/setup-server.sh"
echo "==> Checking https://$DOMAIN"
curl -fsS "https://$DOMAIN/api/health" && echo && echo "Live: https://$DOMAIN"
