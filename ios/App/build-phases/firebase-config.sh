#!/bin/sh
# Xcode build phase «Firebase config (optional)», target App, after Copy Bundle Resources.
#
# GoogleService-Info.plist is not in git (public repo). When ios/App/App/GoogleService-Info.plist
# exists (CI decodes it from the IOS_GOOGLE_SERVICE_INFO_PLIST_B64 secret, scripts/ios-archive.sh copies
# GOOGLE_SERVICE_INFO=…, or it was dragged into Xcode), this phase:
#   1. copies it into the app bundle, where FirebaseApp.configure() (called by
#      @capacitor-firebase/authentication) looks for it;
#   2. adds its REVERSED_CLIENT_ID as a URL scheme to the built Info.plist (Google sign-in needs it).
# Without the file the app builds as before: guest entry works, Apple/Google sign-in does not.
# Values are never printed.
set -eu

SRC="${SRCROOT}/App/GoogleService-Info.plist"
INFO="${TARGET_BUILD_DIR}/${INFOPLIST_PATH}"
DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/GoogleService-Info.plist"
PB="${PLISTBUDDY:-/usr/libexec/PlistBuddy}"
PLUTIL="${PLUTIL:-plutil}"

if [ ! -f "$SRC" ]; then
  echo "warning: Firebase config absent (ios/App/App/GoogleService-Info.plist): Apple and Google sign-in will not work in this build."
  exit 0
fi

bundle=$("$PB" -c "Print :BUNDLE_ID" "$SRC")
if [ "$bundle" != "$PRODUCT_BUNDLE_IDENTIFIER" ]; then
  echo "error: GoogleService-Info.plist belongs to another bundle id, expected $PRODUCT_BUNDLE_IDENTIFIER."
  exit 1
fi
scheme=$("$PB" -c "Print :REVERSED_CLIENT_ID" "$SRC")
[ -n "$scheme" ] || { echo "error: GoogleService-Info.plist has no REVERSED_CLIENT_ID."; exit 1; }

cp "$SRC" "$DEST"

if "$PLUTIL" -extract CFBundleURLTypes xml1 -o - "$INFO" 2>/dev/null | grep -qF "<string>$scheme</string>"; then
  echo "Firebase config: present; Google URL scheme: already in Info.plist"
  exit 0
fi
"$PB" -c "Print :CFBundleURLTypes" "$INFO" >/dev/null 2>&1 || "$PB" -c "Add :CFBundleURLTypes array" "$INFO"
"$PB" -c "Add :CFBundleURLTypes:0 dict" "$INFO"
"$PB" -c "Add :CFBundleURLTypes:0:CFBundleURLName string google-sign-in" "$INFO"
"$PB" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$INFO"
"$PB" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string $scheme" "$INFO"
echo "Firebase config: present; Google URL scheme: added"
