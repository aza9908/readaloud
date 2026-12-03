#!/usr/bin/env bash
# Applies an unpacked Bookser release on the VPS: website, data server and speech session check.
# Backs everything up first and restores the backup if a health check fails.
# Optional: TELEGRAM_BOT_TOKEN=… GEMINI_API_KEY=… bash vps-apply.sh DIR
set -euo pipefail
shopt -s nullglob
cd /
STAMP="$(date +%Y%m%d-%H%M%S)"
DATA="$(readlink -f /opt/bookser-data/current)"
SPEECH="$(readlink -f /opt/bookser-speech/current)"
WORK="${1:?usage: vps-apply.sh UNPACKED_RELEASE_DIR}"
WEB=/var/www/readaloud

# Refuse to start on a nearly full disk: SQLite must always be able to write reader progress.
FREE_MB=$(df -Pm / | awk 'NR==2 {print $4}')
if [ "$FREE_MB" -lt 1500 ]; then echo "Only ${FREE_MB} MB free on /, not deploying" >&2; exit 1; fi
# Keep just the two newest server backups.
# Never pass an empty glob to ls: with no arguments ls lists the current directory.
prune() {
  local keep=$1; shift
  [ "$#" -gt "$keep" ] || return 0
  ls -dt -- "$@" | tail -n +"$((keep + 1))" | while IFS= read -r old; do
    case "$old" in /opt/bookser-data/backup-*|/opt/bookser-speech/*backup-*) rm -rf -- "$old" ;; esac
  done
}
prune 2 /opt/bookser-data/backup-*
prune 2 /opt/bookser-speech/kazakhstan.js.backup-* /opt/bookser-speech/code-backup-*.tgz

echo "Backing up to /opt/bookser-*/backup-$STAMP"
cp -a "$DATA" "/opt/bookser-data/backup-$STAMP"
(cd "$SPEECH" && tar -czf "/opt/bookser-speech/code-backup-$STAMP.tgz" ./*.js ./*.mjs ./*.d.mts)
# The site is rebuilt from git; only index.html decides which assets load, so back up just that.
[ -d "$WORK/web" ] && cp -a "$WEB/index.html" "/var/www/readaloud-index.html.backup"

restore() {
  echo "Health check failed, restoring the backup" >&2
  rm -rf "$DATA" && cp -a "/opt/bookser-data/backup-$STAMP" "$DATA"
  tar -xzf "/opt/bookser-speech/code-backup-$STAMP.tgz" -C "$SPEECH"
  [ -f /var/www/readaloud-index.html.backup ] && cp -a /var/www/readaloud-index.html.backup "$WEB/index.html"
  systemctl restart bookser-data bookser-speech
  exit 1
}

# Server: overlay code, keep node_modules and anything local.
(cd "$WORK/server" && find . -path ./test -prune -o -type f -print | while read -r f; do
  install -D -m 0644 "$f" "$DATA/$f"; done)
cp "$DATA/deploy/bookser-data.service" /etc/systemd/system/bookser-data.service
# Speech: code files only; node_modules, models and voices stay as installed.
for f in "$WORK"/speech/*.js "$WORK"/speech/*.mjs "$WORK"/speech/*.d.mts; do install -m 0644 "$f" "$SPEECH/$(basename "$f")"; done

# Website for bookser.airl.kz. Old hashed assets stay so open tabs keep working.
if [ -d "$WORK/web" ]; then cp -a "$WORK/web/." "$WEB/"; echo "Website updated in $WEB"; fi

# Optional keys. Existing values are replaced, nothing else in the file changes.
ENV=/etc/bookser-data.env
touch "$ENV" && chmod 600 "$ENV" && chown root:root "$ENV"
for name in TELEGRAM_BOT_TOKEN GEMINI_API_KEY; do
  value="${!name:-}"
  [ -z "$value" ] && continue
  grep -v "^$name=" "$ENV" > "$ENV.next" || true
  printf '%s=%s\n' "$name" "$value" >> "$ENV.next"
  install -m 600 -o root -g root "$ENV.next" "$ENV" && rm -f "$ENV.next"
  echo "Set $name"
done

# Nginx: the iPhone app loads on-device speech models from /assets/speech/.
CONF="$(grep -rl 'location /assets/speech/' /etc/nginx 2>/dev/null | head -1 || true)"
if [ -n "$CONF" ] && ! grep -q 'capacitor://localhost' "$CONF"; then
  cp -a "$CONF" "$CONF.backup-$STAMP"
  sed -i '/location \/assets\/speech\/ *{/a\        add_header Access-Control-Allow-Origin "capacitor://localhost";' "$CONF"
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "nginx: added the capacitor header"
  else cp -a "$CONF.backup-$STAMP" "$CONF"; echo "nginx: change rejected by nginx -t, left as it was" >&2; fi
fi

# Russian guide voice: clear male Ruslan (Piper, medium). Previous voice kept as a backup;
# if the new one fails a test synthesis, the old one is put back.
VOICES="$SPEECH/guide-voices"; [ -d "$VOICES" ] || VOICES=/opt/bookser-speech/guide-voices
RU="$VOICES/ru"
if [ -d "$RU" ] && ! grep -q '"ruslan"\|ruslan' "$RU/voice.onnx.json" 2>/dev/null; then
  HF=https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/ruslan/medium
  TMP="$(mktemp -d)"
  if curl -fsSL --max-time 300 -o "$TMP/voice.onnx" "$HF/ru_RU-ruslan-medium.onnx" \
     && curl -fsSL --max-time 60 -o "$TMP/voice.onnx.json" "$HF/ru_RU-ruslan-medium.onnx.json" \
     && [ "$(stat -c %s "$TMP/voice.onnx")" -gt 10000000 ] \
     && node -e 'JSON.parse(require("fs").readFileSync(process.argv[1]))' "$TMP/voice.onnx.json"; then
    rm -rf "$VOICES/ru.backup" && cp -a "$RU" "$VOICES/ru.backup"
    install -m 0644 "$TMP/voice.onnx" "$RU/voice.onnx"
    install -m 0644 "$TMP/voice.onnx.json" "$RU/voice.onnx.json"
    PIPER_BIN="${BOOKSER_GUIDE_PIPER:-$VOICES/piper/piper}"
    echo "Привет! Я Шырақ." | "$PIPER_BIN" --model "$RU/voice.onnx" --output_raw > "$TMP/test.raw" 2>/dev/null || true
    if [ "$(stat -c %s "$TMP/test.raw" 2>/dev/null || echo 0)" -gt 20000 ]; then
      echo "Russian guide voice: Ruslan installed"
    else
      cp -a "$VOICES/ru.backup/." "$RU/"; echo "Russian guide voice: Ruslan failed a test synthesis, kept the old voice" >&2
    fi
  else
    echo "Russian guide voice: download failed, kept the old voice" >&2
  fi
  rm -rf "$TMP"
fi

systemctl daemon-reload
systemctl restart bookser-data
systemctl restart bookser-speech
for i in $(seq 1 20); do
  curl -fsS http://127.0.0.1:8798/healthz >/dev/null 2>&1 && curl -fsS http://127.0.0.1:8797/healthz >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS http://127.0.0.1:8798/healthz >/dev/null || restore
curl -fsS http://127.0.0.1:8797/healthz >/dev/null || restore
echo "Bookser website, server and speech are up"
