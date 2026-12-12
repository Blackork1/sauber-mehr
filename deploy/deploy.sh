#!/usr/bin/env bash
set -euo pipefail


# ROOT="/home/webadmin/apps/sauber-mehr"
ROOT="/apps/sauber-mehr"
REPO_DIR="$ROOT"
COMPOSE_FILE="$ROOT/docker-compose.yml"
BRANCH="${DEPLOY_BRANCH:-main}"


exec 9>/tmp/deploy-sauber-mehr.lock
if ! flock -n 9; then
  echo "[deploy] Deploy läuft bereits – Abbruch."
  exit 0
fi

echo "[deploy] 📦 Deployment: sauber-mehr"
echo "[deploy] REPO: $REPO_DIR | BRANCH: $BRANCH"

mkdir -p /root/.ssh
chmod 700 /root/.ssh
chmod 600 /root/.ssh/id_ed25519 || true
touch /root/.ssh/known_hosts
ssh-keyscan -H github.com >> /root/.ssh/known_hosts 2>/dev/null || true

export GIT_SSH_COMMAND="ssh -i /root/.ssh/id_ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"
git config --global --add safe.directory "$REPO_DIR" >/dev/null 2>&1 || true

cd "$REPO_DIR"
echo "[deploy] 🔄 Git Update (ROOT)…"
git fetch origin --prune
git checkout -f "$BRANCH"
git reset --hard "origin/$BRANCH"

# Der Webhook sieht das Projekt einschließlich der unversionierten .env.contact über /apps.
if [[ ! -s "$ROOT/.env.contact" || ! -r "$ROOT/.env.contact" ]]; then
  echo "[deploy] .env.contact fehlt, ist leer oder nicht lesbar. Die laufende App bleibt unverändert." >&2
  exit 1
fi

compose=(docker compose -f "$COMPOSE_FILE")
"${compose[@]}" config --quiet
echo "[deploy] Website bauen"
"${compose[@]}" build app

# Die Datenbank bei Bedarf starten. Nur die App bei jedem Push neu erstellen,
# damit auch Änderungen an .env.contact ohne Änderungen am Image wirksam werden.
"${compose[@]}" up -d postgres
"${compose[@]}" up -d --no-deps --force-recreate app
echo "[deploy] Website neu gestartet. Webhook unverändert."
