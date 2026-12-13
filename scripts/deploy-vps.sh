#!/usr/bin/env bash
# One command to roll the Bookser server and speech service out to the VPS.
#
#   scripts/deploy-vps.sh root@bookser.airl.kz
#   TELEGRAM_BOT_TOKEN=… GEMINI_API_KEY=… scripts/deploy-vps.sh root@bookser.airl.kz
#
# Run it from a checkout of aza9908/readaloud on a machine that can ssh to the VPS.
# It ships release/bookser-kazakh-speech (override with BRANCH=…), keeps a dated backup of
# both services, overlays the new files (node_modules and models stay), adds the optional
# keys to /etc/bookser-data.env, adds the Capacitor CORS header for /assets/speech/ if it is
# missing, validates nginx, restarts and health-checks. If a health check fails, the backup
# is restored automatically.
set -euo pipefail
HOST="${1:?usage: scripts/deploy-vps.sh user@host}"
BRANCH="${BRANCH:-release/bookser-kazakh-speech}"
cd "$(git rev-parse --show-toplevel)"
git fetch -q origin "$BRANCH"
SHA="$(git rev-parse --short "origin/$BRANCH")"
ARCHIVE="$(mktemp -t bookser-XXXX).tar.gz"
git archive --format=tar.gz -o "$ARCHIVE" "origin/$BRANCH" server $(git ls-tree --name-only "origin/$BRANCH" speech/ | grep -E '\.(js|mjs|d\.mts)$')
echo "Shipping $BRANCH @ $SHA to $HOST"
scp -q "$ARCHIVE" "$HOST:/tmp/bookser-release.tar.gz"
rm -f "$ARCHIVE"

# The keys travel inside the script on stdin, never on the ssh command line, where every local
# user could read them from the process list.
{ printf 'export TELEGRAM_BOT_TOKEN=%q GEMINI_API_KEY=%q REVENUECAT_SECRET_API_KEY=%q REVENUECAT_WEBHOOK_AUTH=%q SHA=%q\n' "${TELEGRAM_BOT_TOKEN:-}" "${GEMINI_API_KEY:-}" "${REVENUECAT_SECRET_API_KEY:-}" "${REVENUECAT_WEBHOOK_AUTH:-}" "$SHA"; cat <<'REMOTE'
set -euo pipefail
STAMP="$(date +%Y%m%d-%H%M%S)"
DATA="$(readlink -f /opt/bookser-data/current)"
SPEECH="$(readlink -f /opt/bookser-speech/current)"
WORK="$(mktemp -d)"
tar -xzf /tmp/bookser-release.tar.gz -C "$WORK"

echo "Backing up to /opt/bookser-*/backup-$STAMP"
cp -a "$DATA" "/opt/bookser-data/backup-$STAMP"
(cd "$SPEECH" && tar -czf "/opt/bookser-speech/code-backup-$STAMP.tgz" ./*.js ./*.mjs ./*.d.mts)

restore() {
  echo "Health check failed, restoring the backup" >&2
  rm -rf "$DATA" && cp -a "/opt/bookser-data/backup-$STAMP" "$DATA"
  tar -xzf "/opt/bookser-speech/code-backup-$STAMP.tgz" -C "$SPEECH"
  systemctl restart bookser-data bookser-speech
  exit 1
}

# Server: overlay code, keep node_modules and anything local.
(cd "$WORK/server" && find . -path ./test -prune -o -type f -print | while read -r f; do
  install -D -m 0644 "$f" "$DATA/$f"; done)
cp "$DATA/deploy/bookser-data.service" /etc/systemd/system/bookser-data.service
# Speech: code files only; node_modules, models and voices stay as installed.
for f in "$WORK"/speech/*.js "$WORK"/speech/*.mjs "$WORK"/speech/*.d.mts; do [ -f "$f" ] && install -m 0644 "$f" "$SPEECH/$(basename "$f")"; done

source "$WORK/server/deploy/iphone.sh"
install_bookser_keys /etc/bookser-data.env || restore

configure_bookser_models || restore
systemctl daemon-reload
systemctl restart bookser-data
systemctl restart bookser-speech
for i in $(seq 1 20); do
  curl -fsS http://127.0.0.1:8798/healthz >/dev/null 2>&1 && curl -fsS http://127.0.0.1:8797/healthz >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS http://127.0.0.1:8798/healthz >/dev/null || restore
curl -fsS http://127.0.0.1:8797/healthz >/dev/null || restore
rm -rf "$WORK" /tmp/bookser-release.tar.gz
echo "Bookser server and speech are up on $SHA"
REMOTE
} | ssh "$HOST" "sudo bash -s"
