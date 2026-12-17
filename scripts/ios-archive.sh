#!/bin/sh
# Bookser iOS archive in one command (macOS with Xcode 26+, Node 22). Used by
# .github/workflows/ios-release.yml and by hand on a Mac.
#
#   sh scripts/ios-archive.sh                      # unsigned Bookser.xcarchive in build/ios-release
#   TEAM_ID=ABCDE12345 sh scripts/ios-archive.sh   # signed with that team (automatic signing)
#   BUILD_NUMBER=7 SKIP_WEB=1 sh scripts/ios-archive.sh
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

if [ -z "${SKIP_WEB:-}" ]; then
  log "web build + cap sync ios (npm run ios:sync)"
  npm run ios:sync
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

log "done: $ARCHIVE"
