#!/bin/bash
# Only Xcode receives the private file. Never publish distribution logs or IPA files.
set -euo pipefail
set +x
umask 077
fail() { echo "::error::$1" >&2; exit 1; }
[[ "$GITHUB_REPOSITORY" = aza9908/readaloud && "$GITHUB_REF" = refs/heads/ios-testflight && "$GITHUB_EVENT_NAME" = push ]] || fail "Untrusted release source"
case "$DELIVERY" in
  sign) destination=export ;;
  testflight) destination=upload ;;
  *) fail "Unexpected delivery mode" ;;
esac
[[ "$OUT" = "$RUNNER_TEMP/bookser-build" && -d "$OUT/Bookser.xcarchive" ]] || fail "Missing checked archive"
options="$OUT/ExportOptions.plist"
check_option() {
  [[ "$(/usr/bin/plutil -extract "$1" raw -o - "$options")" = "$2" ]] || fail "Invalid export option: $1"
}
check_option destination "$destination"
check_option method app-store-connect
check_option teamID 3YM4Y4DLLQ
check_option signingStyle automatic
check_option manageAppVersionAndBuildNumber false

[[ "${KEY_ID:-}" =~ ^[A-Z0-9]{10}$ ]] || fail "Missing or invalid BOOKSER_ASC_KEY_ID"
[[ "${ISSUER_ID:-}" =~ ^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$ ]] || fail "Missing or invalid BOOKSER_ASC_ISSUER_ID"
[[ "${KEY_P8:-}" == "-----BEGIN PRIVATE KEY-----"* ]] || fail "Provide the raw Apple .p8 in BOOKSER_ASC_PRIVATE_KEY"
work="$RUNNER_TEMP/bookser-signing"
mkdir -m 700 "$work"
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
key="$work/AuthKey_${KEY_ID}.p8"
printf '%s\n' "$KEY_P8" > "$key"
unset KEY_P8
/usr/bin/openssl pkey -in "$key" -noout -passin pass: >/dev/null 2>&1 || fail "Invalid Apple key format"
if ! /usr/bin/xcrun xcodebuild -exportArchive \
    -archivePath "$OUT/Bookser.xcarchive" -exportPath "$work/output" \
    -exportOptionsPlist "$options" -allowProvisioningUpdates \
    -authenticationKeyPath "$key" -authenticationKeyID "$KEY_ID" \
    -authenticationKeyIssuerID "$ISSUER_ID" > "$work/export.log" 2>&1; then
  if grep -Eqi 'unauthorized|authentication|invalid token|401|API key' "$work/export.log"; then
    fail "Apple authentication failed. Check team key, key ID and issuer."
  elif grep -Eqi 'profile|certificate|cloud.sign|permission|403|agreement' "$work/export.log"; then
    fail "Check cloud signing permissions, team, App ID capabilities and Apple agreements."
  elif grep -Eqi 'already.*(uploaded|used)|version.*higher|duplicate binary|train.*closed' "$work/export.log"; then
    fail "Check App Store version and build number. Use a new push for a new build."
  else
    fail "Xcode export failed. Distribution logs were kept private."
  fi
fi
rm -f "$key"
if [[ "$DELIVERY" = sign ]]; then
  files=("$work/output/"*.ipa)
  [[ ${#files[@]} = 1 && -f "${files[0]}" ]] || fail "Expected a single signed IPA"
  /usr/bin/ditto -x -k "${files[0]}" "$work/verify"
  VERIFY_SIGNED_APP="$work/verify/Payload/App.app" python3 scripts/ci/bookser-archive.py
  echo "Apple distribution signature verified. No upload." >> "$GITHUB_STEP_SUMMARY"
else
  echo "Xcode uploaded Bookser $IOS_VERSION ($BUILD_NUMBER) to App Store Connect for TestFlight processing. No App Review submission." >> "$GITHUB_STEP_SUMMARY"
fi
