#!/usr/bin/env bash
# Applies an unpacked Bookser release on the VPS: website, data server, speech service and nginx headers.
# Backs everything up first and restores the backup if a health check fails.
# Optional: TELEGRAM_BOT_TOKEN=… GEMINI_API_KEY=… bash vps-apply.sh DIR
set -euo pipefail
shopt -s nullglob
STAMP="$(date +%Y%m%d-%H%M%S)"
WORK="${1:?usage: vps-apply.sh UNPACKED_RELEASE_DIR}"
WEB=/var/www/readaloud

# Refuse to start on a nearly full disk: SQLite must always be able to write reader progress.
FREE_MB=$(df -Pm / | awk 'NR==2 {print $4}')
if [ "$FREE_MB" -lt 1500 ]; then echo "Only ${FREE_MB} MB free on /, not deploying" >&2; exit 1; fi

publish_site() {
  # Keep the old entry point until every new hashed asset is readable.
  chmod -R a+rX "$WORK/web"
  install -m 0644 "$WORK/web/index.html" "$WEB/.index-$STAMP.tmp"
  mv "$WORK/web/index.html" "$WORK/website-index.html"
  cp -a "$WORK/web/." "$WEB/"
  mv -f "$WEB/.index-$STAMP.tmp" "$WEB/index.html"
  echo "Website updated in $WEB"
}

# Prefix the deployment commit with [web-only] to update static files
# without touching nginx, data, speech or their service configuration.
mode=$(cat "$WORK/web/.bookser-release-mode")
mv "$WORK/web/.bookser-release-mode" "$WORK/release-mode"
case "$mode" in
  web-only)
    test -s "$WORK/web/index.html"
    cp -a "$WEB/index.html" /var/www/readaloud-index.html.backup
    publish_site
    echo "Published static files only"
    exit 0 ;;
  web-data)
    source "$WORK/server/deploy/web-data.sh"
    exit 0 ;;
  classroom)
    # Deliberately skip web publication, key rotation, model changes and full overlay.
    # Do not pass unrelated deployment credentials to the classroom installer.
    exec env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/bin/python3 -I "$WORK/server/deploy/education.py" "$WORK" ;;
  full) ;;
  *) echo "Invalid release mode" >&2; exit 1 ;;
esac

# Capture a short pre-restart host sample. Nothing about a child, an
# address, a process command line or a recording goes into the log.
# Diagnostics must never block a deployment on a machine without procfs.
if command -v python3 >/dev/null && [ -r /proc/stat ]; then
  python3 - <<'PYHOST' || echo "ASR host sample unavailable"
import os, time
def cpu():
    with open("/proc/stat") as f:
        return [int(v) for v in f.readline().split()[1:9]]
before = cpu()
time.sleep(1)
delta = [b - a for a, b in zip(before, cpu())]
ticks = max(1, sum(delta))
with open("/proc/meminfo") as f:
    mem = {line.split(":")[0]:int(line.split()[1]) // 1024 for line in f}
print("ASR host vCPU=%d load1=%.2f load5=%.2f idle=%.1f%% iowait=%.1f%% steal=%.1f%% availableMiB=%d totalMiB=%d swapUsedMiB=%d"
      % (len(os.sched_getaffinity(0)), *os.getloadavg()[:2], 100*delta[3]/ticks,
         100*delta[4]/ticks, 100*delta[7]/ticks, mem["MemAvailable"], mem["MemTotal"],
         mem["SwapTotal"] - mem["SwapFree"]))
PYHOST
fi
cd /
DATA="$(readlink -f /opt/bookser-data/current)"
SPEECH="$(readlink -f /opt/bookser-speech/current)"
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
voice_assets=()
for folder in kk-practice ru-practice; do
  if [ -d "$SPEECH/$folder" ]; then voice_assets+=("$folder"); fi
done
(cd "$SPEECH" && tar -czf "/opt/bookser-speech/code-backup-$STAMP.tgz" ./*.js ./*.mjs ./*.d.mts ./*.py "${voice_assets[@]}")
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

# Optional patched sherpa-onnx library, next to the stock package (never over it). speech/sherpa-addon.js
# loads it only when BOOKSER_CONTEXT_EARLY_STOP is set, and falls back to the stock library if it is missing
# or does not load. A failure here never stops the deploy.
if [ -f "$WORK/speech-patched/libsherpa-onnx-c-api.so" ] && [ -f "$WORK/speech-patched/SHA256" ]; then
  bash "$WORK/speech-patched/assemble-patched.sh" "$SPEECH/node_modules/sherpa-onnx-linux-x64" \
    "$WORK/speech-patched/libsherpa-onnx-c-api.so" "$(cut -d' ' -f1 "$WORK/speech-patched/SHA256")" "$SPEECH/sherpa-patched" ||
    echo "Patched sherpa library not installed; the stock library stays in use" >&2
fi
# The switch itself: a drop-in only while the repository variable lists languages; unset removes it.
if printf '%s' "${BOOKSER_CONTEXT_EARLY_STOP:-}" | grep -Eqx '(ru|kk|en)(,(ru|kk|en))*'; then
  mkdir -p /etc/systemd/system/bookser-speech.service.d
  printf '[Service]\nEnvironment=BOOKSER_CONTEXT_EARLY_STOP=%s\n' "$BOOKSER_CONTEXT_EARLY_STOP" \
    > /etc/systemd/system/bookser-speech.service.d/context-early-stop.conf
  echo "BOOKSER_CONTEXT_EARLY_STOP=$BOOKSER_CONTEXT_EARLY_STOP"
else
  rm -f /etc/systemd/system/bookser-speech.service.d/context-early-stop.conf
fi

# Install the same word catalogue used in development, including its syllable timings.
install -d -m 0755 "$SPEECH/kk-practice"
install -m 0644 "$WORK/server/deploy/kk-practice/"*.mp3 "$WORK/server/deploy/kk-practice/timings.json" "$SPEECH/kk-practice/"

install -d -m 0755 "$SPEECH/ru-practice"
install -m 0644 "$WORK/server/deploy/ru-practice/"*.mp3 "$SPEECH/ru-practice/"

# Website for bookser.airl.kz. Old hashed assets stay so open tabs keep working.
publish_site

source "$WORK/server/deploy/iphone.sh"
install_bookser_keys /etc/bookser-data.env || restore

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

# Nginx: Firebase Auth's helper pages on bookser.airl.kz (deploy/bookser-firebase-auth.conf), so that
# Google / Apple sign-in never shows readai-4f87b.firebaseapp.com once the build uses
# VITE_FIREBASE_AUTH_DOMAIN=bookser.airl.kz (docs/AUTH_DOMAIN.md). The snippet is installed every time;
# the include line is added once to the 443 server block, right after the security-headers include.
# nginx -t guards both steps, and a failure puts the previous files back.
if [ -f "$WORK/deploy/bookser-firebase-auth.conf" ]; then
  mkdir -p /etc/nginx/snippets
  AUTH_SNIPPET=/etc/nginx/snippets/bookser-firebase-auth.conf
  [ -f "$AUTH_SNIPPET" ] && cp -a "$AUTH_SNIPPET" "$AUTH_SNIPPET.backup-$STAMP"
  install -m 0644 "$WORK/deploy/bookser-firebase-auth.conf" "$AUTH_SNIPPET"
  SITE="$(grep -Rl 'server_name bookser.airl.kz' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | head -1 || true)"
  [ -n "$SITE" ] && SITE="$(readlink -f "$SITE")"
  if [ -n "$SITE" ] && ! grep -q 'bookser-firebase-auth.conf' "$SITE"; then
    cp -a "$SITE" "$SITE.backup-auth-$STAMP"
    # Only the server block that has the TLS key (the 443 one) gets the include.
    awk '
      { print }
      /^[[:space:]]*include[[:space:]]+snippets\/bookser-security-headers\.conf;/ && seen_key && !added { print "    include snippets/bookser-firebase-auth.conf;"; added = 1 }
      /^[[:space:]]*ssl_certificate_key[[:space:]]/ { seen_key = 1 }
    ' "$SITE.backup-auth-$STAMP" > "$SITE"
    grep -q 'bookser-firebase-auth.conf' "$SITE" || cp -a "$SITE.backup-auth-$STAMP" "$SITE"
  fi
  if nginx -t 2>/dev/null; then
    systemctl reload nginx
    grep -q 'bookser-firebase-auth.conf' "${SITE:-/dev/null}" && echo "nginx: Firebase Auth helper served on bookser.airl.kz (/__/auth/)"
  else
    echo "nginx: Firebase Auth proxy rejected by nginx -t, restoring the previous files" >&2
    [ -n "${SITE:-}" ] && [ -f "$SITE.backup-auth-$STAMP" ] && cp -a "$SITE.backup-auth-$STAMP" "$SITE"
    if [ -f "$AUTH_SNIPPET.backup-$STAMP" ]; then cp -a "$AUTH_SNIPPET.backup-$STAMP" "$AUTH_SNIPPET"; else rm -f "$AUTH_SNIPPET"; fi
    nginx -t 2>/dev/null && systemctl reload nginx
  fi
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

configure_bookser_models || restore
# The companion is optional. An install failure must never interrupt verification.
if [ -f "$WORK/server/deploy/install-reading-stream.sh" ]; then
  [ -f "$SPEECH/node_modules/faye-websocket/package.json" ] || echo "Bookser reading stream: check faye-websocket installation" >&2
  bash "$WORK/server/deploy/install-reading-stream.sh" "$WORK" "$SPEECH" || echo "Using the original reading API" >&2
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
