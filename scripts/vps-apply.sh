#!/usr/bin/env bash
# Applies an unpacked Bookser release on the VPS: website, data server, speech service and nginx headers.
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

# ElevenLabs key for the speech service (Shyraq's voice). Root-only file, loaded by a drop-in.
if [ -n "${ELEVENLABS_API_KEY:-}" ]; then
  printf 'ELEVENLABS_API_KEY=%s\n' "$ELEVENLABS_API_KEY" > /etc/bookser-speech.env.next
  install -m 600 -o root -g root /etc/bookser-speech.env.next /etc/bookser-speech.env && rm -f /etc/bookser-speech.env.next
  mkdir -p /etc/systemd/system/bookser-speech.service.d
  printf '[Service]\nEnvironmentFile=-/etc/bookser-speech.env\n' > /etc/systemd/system/bookser-speech.service.d/elevenlabs.conf
  echo "Set ELEVENLABS_API_KEY"
fi

# Nginx: painted covers for own tales take up to ~35 s, so the data API needs a 60 s read timeout.
# Only the proxy_read_timeout line inside the /api/bookser/ location is touched; nginx -t guards it.
DATA_CONF="$(grep -Rl 'location \^~ /api/bookser/' /etc/nginx 2>/dev/null | head -1 || true)"
[ -n "$DATA_CONF" ] && DATA_CONF="$(readlink -f "$DATA_CONF")"
if [ -n "$DATA_CONF" ] && awk '/location \^~ \/api\/bookser\//{f=1} f&&/proxy_read_timeout/{gsub(/[^0-9]/,"",$2); if ($2+0 < 60) bad=1} f&&/}/{f=0} END{exit !bad}' "$DATA_CONF"; then
  cp -a "$DATA_CONF" "$DATA_CONF.backup-$STAMP"
  awk '/location \^~ \/api\/bookser\//{f=1} f&&/proxy_read_timeout/{sub(/proxy_read_timeout[^;]*;/,"proxy_read_timeout 60s;")} f&&/}/{f=0} {print}' "$DATA_CONF.backup-$STAMP" > "$DATA_CONF"
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "nginx: data API read timeout set to 60s"
  else cp -a "$DATA_CONF.backup-$STAMP" "$DATA_CONF"; echo "nginx: timeout change rejected by nginx -t, left as it was" >&2; fi
fi

# Nginx: the iPhone app loads on-device speech models from /assets/speech/.
# sites-enabled holds symlinks: -R follows them, and readlink edits the real file so the backup is a copy, not a link.
CONF="$(grep -Rl 'location /assets/speech/' /etc/nginx 2>/dev/null | head -1 || true)"
[ -n "$CONF" ] && CONF="$(readlink -f "$CONF")"
if [ -n "$CONF" ] && ! grep -q 'capacitor://localhost' "$CONF"; then
  cp -a "$CONF" "$CONF.backup-$STAMP"
  sed -i '/location \/assets\/speech\/ *{/a\        add_header Access-Control-Allow-Origin "capacitor://localhost";' "$CONF"
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "nginx: added the capacitor header"
  else cp -a "$CONF.backup-$STAMP" "$CONF"; echo "nginx: change rejected by nginx -t, left as it was" >&2; fi
fi

# Nginx: HSTS, CSP and the other security headers for the site (deploy/bookser-security-headers.conf).
# The snippet is installed every time; the include lines are added once, after the TLS key line of
# the server block and inside every location that has its own add_header (nginx drops inherited
# add_header directives there). Any change is validated with nginx -t and undone if it fails.
if [ -f "$WORK/deploy/bookser-security-headers.conf" ]; then
  mkdir -p /etc/nginx/snippets
  install -m 0644 "$WORK/deploy/bookser-security-headers.conf" /etc/nginx/snippets/bookser-security-headers.conf
  SITE="$(grep -Rl 'server_name bookser.airl.kz' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | head -1 || true)"
  [ -n "$SITE" ] && SITE="$(readlink -f "$SITE")"
  if [ -n "$SITE" ] && ! grep -q 'bookser-security-headers.conf' "$SITE"; then
    cp -a "$SITE" "$SITE.backup-$STAMP"
    awk '
      {
        line = $0
        # A one-line location with its own add_header: put the include before the closing brace.
        if (line ~ /^[[:space:]]*location/ && line ~ /add_header/ && line ~ /\}[[:space:]]*$/) {
          sub(/\}[[:space:]]*$/, "include snippets/bookser-security-headers.conf; }", line); print line; next
        }
        print line
        if (line ~ /^[[:space:]]*ssl_certificate_key[[:space:]]/) print "    include snippets/bookser-security-headers.conf;"
        n = gsub(/\{/, "{", line); for (i = 0; i < n; i++) { depth++; done[depth] = 0 }
        depth -= gsub(/\}/, "}", line)
        if (line ~ /^[[:space:]]*add_header[[:space:]]/ && depth > 1 && !done[depth]) {
          print "        include snippets/bookser-security-headers.conf;"; done[depth] = 1
        }
      }
    ' "$SITE.backup-$STAMP" > "$SITE"
    if nginx -t 2>/dev/null; then echo "nginx: security headers enabled in $SITE"
    else cp -a "$SITE.backup-$STAMP" "$SITE"; echo "nginx: security headers rejected by nginx -t, left as it was" >&2; fi
  fi
  nginx -t 2>/dev/null && systemctl reload nginx
fi

# Russian guide voice: back to the female voice. The deploy of 3 Dec installed male Ruslan and
# kept the previous voice in ru.backup; put it back once, and keep Ruslan aside.
VOICES="$SPEECH/guide-voices"; [ -d "$VOICES" ] || VOICES=/opt/bookser-speech/guide-voices
RU="$VOICES/ru"
if [ -d "$VOICES/ru.backup" ] && grep -q ruslan "$RU/voice.onnx.json" 2>/dev/null \
   && ! grep -q ruslan "$VOICES/ru.backup/voice.onnx.json" 2>/dev/null; then
  rm -rf "$VOICES/ru.ruslan" && cp -a "$RU" "$VOICES/ru.ruslan"
  cp -a "$VOICES/ru.backup/." "$RU/"
  echo "Russian guide voice: female voice restored"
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
