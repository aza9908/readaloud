# Sourced by scripts/vps-apply.sh (errexit, nounset, pipefail).
# The release is staged and verified before touching the live data service.
DATA="$(readlink -f /opt/bookser-data/current)"
NODE=/opt/bookser-speech/runtime/node-v22.23.5-linux-x64/bin/node
BACKUP="/opt/bookser-data/backup-$STAMP"
test -x "$NODE"
test -f "$DATA/main.mjs"
test -s "$WORK/server/reading-public.json"
test -s "$WORK/web/index.html"
test -s "$WEB/index.html"
test ! -e "$BACKUP"
health() {
  curl -fsS --max-time 4 http://127.0.0.1:8798/readyz >/dev/null &&
  curl -fsS --max-time 4 http://127.0.0.1:8797/healthz >/dev/null
}
health
"$NODE" --check "$WORK/server/main.mjs"
(cd "$WORK/server" && "$NODE" --input-type=module -e '
  import { configuredReadingServices } from "./readingAI.mjs";
  import { webBooks } from "./webBooks.mjs";
  if (!configuredReadingServices({}).chat || !webBooks()) process.exit(1);
')
has_ocr() {
  local langs language
  langs=$(/usr/bin/tesseract --list-langs 2>/dev/null) || return 1
  for language in kaz rus eng; do grep -Fxq "$language" <<< "$langs" || return 1; done
}
if ! has_ocr; then
  echo 'Installing missing printed text recognition support'
  apt-get -o DPkg::Lock::Timeout=60 update -qq
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get -o DPkg::Lock::Timeout=60 -y --no-remove --no-upgrade --no-install-recommends install \
    tesseract-ocr tesseract-ocr-rus tesseract-ocr-kaz tesseract-ocr-eng
fi
has_ocr
BOOKSER_OCR_NATIVE_TEST=1 "$NODE" --test "$WORK/server/deploy/ocr-check.mjs"
health
cp -a "$DATA" "$BACKUP"
cp -a "$WEB/index.html" "$BACKUP/.previous-index.html"
files=("$WORK"/server/*.mjs "$WORK"/server/*.cjs "$WORK"/server/*.d.mts "$WORK/server/reading-public.json")
rollback_data() {
  local status=$? file name
  trap - EXIT
  if [ "$status" = 0 ]; then return; fi
  echo 'Release check failed. Restoring the previous application.' >&2
  set +e
  install -m 0644 "$BACKUP/.previous-index.html" "$WEB/.restore-$STAMP.tmp" &&
    mv -f "$WEB/.restore-$STAMP.tmp" "$WEB/index.html"
  for file in "${files[@]}"; do
    name=$(basename "$file")
    if [ -f "$BACKUP/$name" ]; then
      cp -a "$BACKUP/$name" "$DATA/$name"
    else
      rm -f -- "$DATA/$name"
    fi
  done
  systemctl restart bookser-data
  curl -fsS --retry 8 --retry-connrefused --retry-delay 1 --max-time 4 http://127.0.0.1:8798/readyz >/dev/null
  exit "$status"
}
trap rollback_data EXIT
for file in "${files[@]}"; do
  install -m 0644 "$file" "$DATA/$(basename "$file")"
done
systemctl restart bookser-data
curl -fsS --retry 12 --retry-connrefused --retry-delay 1 --max-time 4 http://127.0.0.1:8798/readyz >/dev/null
health
for origin in https://bookser.airl.kz capacitor://localhost; do
  status=$(curl --max-time 6 -sS -o /dev/null -w '%{http_code}' -H "Origin: $origin" \
    -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:8798/api/bookser/retell/material)
  test "$status" = 401
done
echo 'Data ready. Web and iOS authentication gates verified.'
publish_site
cmp "$WORK/website-index.html" "$WEB/index.html"
health
trap - EXIT
echo 'Web and data released. Speech service unchanged.'
