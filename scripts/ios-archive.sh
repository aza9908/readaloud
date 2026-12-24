#!/bin/sh
# Bookser iOS archive in one command (macOS with Xcode 26+, Node 22). Used by
# .github/workflows/ios-release.yml and by hand on a Mac.
#
#   sh scripts/ios-archive.sh                      # unsigned Bookser.xcarchive in build/ios-release
#   TEAM_ID=ABCDE12345 sh scripts/ios-archive.sh   # signed with that team (automatic signing)
#   BUILD_NUMBER=7 SKIP_WEB=1 sh scripts/ios-archive.sh
#   GOOGLE_SERVICE_INFO=~/Downloads/GoogleService-Info.plist sh scripts/ios-archive.sh
#
# GOOGLE_SERVICE_INFO: the Firebase iOS config (not in git). It is copied to the git-ignored
# ios/App/App/GoogleService-Info.plist; the build phase ios/App/build-phases/firebase-config.sh puts it
# into the app and adds the Google sign-in URL scheme. Without it Apple/Google sign-in do not work.
#
# Steps: npm run ios:sync (the App Store web build: tsc, vite build with the production
# bookser.airl.kz backend, cap sync ios), resolve Swift packages, xcodebuild archive for
# "generic/platform=iOS". Without TEAM_ID nothing is signed by a team: the archive carries an
# ad-hoc signature with the app's entitlements (Sign in with Apple), so that Xcode Organizer
# re-signs it with the account's distribution identity and keeps them. No certificates,
# profiles or keys are read or written here.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="${OUT:-$ROOT/build/ios-release}"
ARCHIVE="$OUT/Bookser.xcarchive"
PROJECT="$ROOT/ios/App/App.xcodeproj"
log() { printf '\n[ios-archive] %s\n' "$*"; }

cd "$ROOT"
mkdir -p "$OUT"

FIREBASE="ios/App/App/GoogleService-Info.plist"
PB="${PLISTBUDDY:-/usr/libexec/PlistBuddy}"
if [ -n "${GOOGLE_SERVICE_INFO:-}" ]; then
  test -f "$GOOGLE_SERVICE_INFO" || { echo "GOOGLE_SERVICE_INFO: no file at $GOOGLE_SERVICE_INFO" >&2; exit 1; }
  if [ "$(cd "$(dirname "$GOOGLE_SERVICE_INFO")" && pwd)/$(basename "$GOOGLE_SERVICE_INFO")" != "$ROOT/$FIREBASE" ]; then
    cp "$GOOGLE_SERVICE_INFO" "$FIREBASE"
  fi
fi
if [ -f "$FIREBASE" ]; then
  bundle=$("$PB" -c "Print :BUNDLE_ID" "$FIREBASE")
  [ "$bundle" = "kz.bookser.app" ] || { echo "GoogleService-Info.plist is not for kz.bookser.app" >&2; exit 1; }
  "$PB" -c "Print :REVERSED_CLIENT_ID" "$FIREBASE" >/dev/null || { echo "GoogleService-Info.plist has no REVERSED_CLIENT_ID" >&2; exit 1; }
  log "Firebase config: present (kz.bookser.app)"
else
  log "WARNING: Firebase config absent. Apple and Google sign-in will not work; set GOOGLE_SERVICE_INFO=/path/to/GoogleService-Info.plist"
fi

[ -n "${CHECK_ONLY:-}" ] && exit 0

if [ -z "${SKIP_WEB:-}" ]; then
  log "check continuous reading and unspoken pronouns"
  node --import tsx --test test/englishReading.test.mjs test/readingMotion.test.mjs test/verifiedReading.test.mjs \
    test/billing.test.mjs test/iosSubscription.test.mjs test/iosSpeech.test.mjs test/storeKitMonthly.test.mjs \
    test/bundledSpeech.test.mjs test/localReadingHints.test.mjs test/voskCsp.test.mjs \
    test/readingStart.test.mjs test/localAuth.test.mjs test/signInProviders.test.mjs \
    test/freeReading.test.mjs test/readingLatency.test.mjs test/classPlans.test.mjs \
    test/classroomClient.test.mjs test/skinPractice.test.mjs
  node --test server/test/classroom.test.mjs server/test/classroomBilling.test.mjs
  log "web build + cap sync ios (npm run ios:sync)"
  npm run ios:sync
  grep -q bookser_pro_monthly ios/App/App/public/assets/index-*.js || { echo "Monthly StoreKit product missing" >&2; exit 1; }
fi
test -f ios/App/App/public/index.html || { echo "ios/App/App/public is empty: run npm run ios:sync" >&2; exit 1; }

log "xcodebuild $(xcodebuild -version | tr '\n' ' ')"
xcodebuild -resolvePackageDependencies -project "$PROJECT" -scheme App -derivedDataPath "$OUT/DerivedData" >/dev/null

set -- -project "$PROJECT" -scheme App -configuration Release -destination "generic/platform=iOS" \
  -derivedDataPath "$OUT/DerivedData" -archivePath "$ARCHIVE"
[ -n "${BUILD_NUMBER:-}" ] && set -- "$@" CURRENT_PROJECT_VERSION="$BUILD_NUMBER"

rm -rf "$ARCHIVE"
if [ -n "${TEAM_ID:-}" ]; then
  log "archive, signed by team $TEAM_ID (automatic signing)"
  xcodebuild "$@" DEVELOPMENT_TEAM="$TEAM_ID" CODE_SIGN_STYLE=Automatic -allowProvisioningUpdates archive
else
  log "archive, unsigned"
  xcodebuild "$@" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" DEVELOPMENT_TEAM="" archive
  APP="$ARCHIVE/Products/Applications/App.app"
  test -d "$APP"
  # Ad-hoc signature (no identity) so the entitlements travel with the archive to Organizer.
  if [ -d "$APP/Frameworks" ]; then
    find "$APP/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -exec codesign --force --sign - --timestamp=none {} \;
  fi
  codesign --force --sign - --timestamp=none --entitlements ios/App/App/App.entitlements "$APP"
  codesign --verify --deep --strict "$APP"
  codesign -d --entitlements - "$APP" 2>/dev/null | grep -q applesignin || { echo "entitlements missing from the archive" >&2; exit 1; }
fi

# Also run for the standalone pre-synced Xcode project (SKIP_WEB=1).
log "check bundled reading models in the archived app"
MODELS="$ARCHIVE/Products/Applications/App.app/public/assets/speech"
diff -qr ios/App/App/public/assets/speech "$MODELS"
(
  cd "$MODELS"
  set -- *.vosk
  test "$#" -eq 3 && test -s VOSK-LICENSE.txt || { echo "Incomplete iOS speech bundle" >&2; exit 1; }
  shasum -a 256 -c SHA256SUMS
)

log "done: $ARCHIVE"
