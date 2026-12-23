#!/usr/bin/env python3
"""Build report for a Bookser .xcarchive: bundle id, version, build, min iOS, size, permission
strings (every language), privacy manifest, entitlements, export compliance, orientations.

    python3 scripts/ios-build-report.py build/ios-release/Bookser.xcarchive > report.md

Reads only the archive; prints Markdown. Exits 1 when a release requirement is missing."""
import os
import plistlib
import subprocess
import sys

archive = sys.argv[1]
app = os.path.join(archive, "Products", "Applications", "App.app")
info = plistlib.load(open(os.path.join(app, "Info.plist"), "rb"))
meta = plistlib.load(open(os.path.join(archive, "Info.plist"), "rb"))
problems = []


def size(path):
    total = 0
    for base, _, files in os.walk(path):
        for name in files:
            full = os.path.join(base, name)
            if not os.path.islink(full):
                total += os.path.getsize(full)
    return total


def strings(lang):
    path = os.path.join(app, f"{lang}.lproj", "InfoPlist.strings")
    if not os.path.exists(path):
        return {}
    try:
        return plistlib.load(open(path, "rb"))
    except Exception:
        text = open(path, "rb").read()
        for enc in ("utf-16", "utf-8"):
            try:
                out = {}
                for line in text.decode(enc).splitlines():
                    if "=" in line and line.strip().startswith('"'):
                        key, value = line.split("=", 1)
                        out[key.strip().strip('"')] = value.strip().rstrip(";").strip().strip('"')
                return out
            except Exception:
                continue
    return {}


def mb(n):
    return f"{n / 1048576:.1f} MB"


firebase_path = os.path.join(app, "GoogleService-Info.plist")
firebase = plistlib.load(open(firebase_path, "rb")) if os.path.exists(firebase_path) else None
schemes = [x for t in info.get("CFBundleURLTypes", []) for x in t.get("CFBundleURLSchemes", [])]
google_scheme = bool(firebase and firebase.get("REVERSED_CLIENT_ID") in schemes)
firebase_ok = bool(firebase and firebase.get("BUNDLE_ID") == info.get("CFBundleIdentifier"))

ents = subprocess.run(["codesign", "-d", "--entitlements", "-", "--xml", app], capture_output=True)
try:
    entitlements = sorted(plistlib.loads(ents.stdout).keys()) if ents.stdout.strip() else []
except Exception:
    entitlements = []

print("# Bookser iOS build report\n")
if not (firebase_ok and google_scheme):
    print("> **WARNING: Firebase config or the Google URL scheme is absent. Apple and Google sign-in will fail;"
          " do not submit this build. Add the IOS_GOOGLE_SERVICE_INFO_PLIST_B64 secret and rerun"
          " (docs/appstore/RELEASE-2.1.0.md).**\n")
rows = [
    ("Bundle ID", info.get("CFBundleIdentifier")),
    ("Display name", info.get("CFBundleDisplayName")),
    ("Version (CFBundleShortVersionString)", info.get("CFBundleShortVersionString")),
    ("Build (CFBundleVersion)", info.get("CFBundleVersion")),
    ("Minimum iOS", info.get("MinimumOSVersion")),
    ("Device family", ", ".join({1: "iPhone", 2: "iPad"}.get(x, str(x)) for x in info.get("UIDeviceFamily", []))),
    ("SDK / Xcode", f'{info.get("DTSDKName")} / Xcode {info.get("DTXcode")} ({info.get("DTXcodeBuild")})'),
    ("Commit", os.environ.get("GITHUB_SHA") or subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()),
    ("App size (uncompressed .app)", mb(size(app))),
    ("  of which web bundle (public/)", mb(size(os.path.join(app, "public")))),
    ("Archive size", mb(size(archive))),
    ("ITSAppUsesNonExemptEncryption", info.get("ITSAppUsesNonExemptEncryption")),
    ("Privacy manifest (PrivacyInfo.xcprivacy)", "present" if os.path.exists(os.path.join(app, "PrivacyInfo.xcprivacy")) else "MISSING"),
    ("Entitlements (ad-hoc/team signature)", ", ".join(entitlements) or "none"),
    ("Signing identity in archive", meta.get("ApplicationProperties", {}).get("SigningIdentity", "none (unsigned)")),
    ("Firebase config", ("present" if firebase_ok else "present, WRONG bundle id") if firebase else "absent: Apple/Google sign-in will fail, guest only"),
    ("Google URL scheme", "present" if google_scheme else "absent"),
    ("Orientations iPhone", ", ".join(o.replace("UIInterfaceOrientation", "") for o in info.get("UISupportedInterfaceOrientations", []))),
    ("Orientations iPad", ", ".join(o.replace("UIInterfaceOrientation", "") for o in info.get("UISupportedInterfaceOrientations~ipad", []))),
    ("Required device capabilities", ", ".join(info.get("UIRequiredDeviceCapabilities", []))),
]
print("| Field | Value |\n| --- | --- |")
for key, value in rows:
    print(f"| {key} | {value} |")

print("\n## Permission strings\n")
langs = ["Base"] + sorted(d[:-6] for d in os.listdir(app) if d.endswith(".lproj") and d != "Base.lproj")
keys = sorted(k for k in info if k.endswith("UsageDescription"))
for key in keys:
    print(f"- **{key}**")
    print(f"  - Info.plist: {info[key]}")
    for lang in langs[1:]:
        value = strings(lang).get(key)
        print(f"  - {lang}: {value if value else 'MISSING'}")
        if not value:
            problems.append(f"{key} has no {lang} text")

for key in ["NSMicrophoneUsageDescription", "NSCameraUsageDescription", "NSPhotoLibraryUsageDescription"]:
    if key not in info:
        problems.append(f"Info.plist lacks {key}")
if info.get("ITSAppUsesNonExemptEncryption") is not False:
    problems.append("ITSAppUsesNonExemptEncryption is not false")
if not os.path.exists(os.path.join(app, "PrivacyInfo.xcprivacy")):
    problems.append("PrivacyInfo.xcprivacy missing")
if not os.path.exists(os.path.join(app, "public", "index.html")):
    problems.append("web bundle missing (public/index.html)")
if firebase and not firebase_ok:
    problems.append("GoogleService-Info.plist is for another bundle id")
if firebase and not google_scheme:
    problems.append("Firebase config is in the app but the Google URL scheme is not in Info.plist")
if info.get("CFBundleDisplayName") != "Bookser":
    problems.append("display name is not Bookser")

if not firebase or not firebase_ok or not google_scheme:
    problems.append("Both native sign-in providers require the iOS Firebase configuration and Google scheme")
if not info.get("CFBundleVersion") or info.get("CFBundleIdentifier") != "kz.bookser.app":
    problems.append("Unexpected iOS bundle identity")
from pathlib import Path
import hashlib
web = Path(app) / "public"
chunks = [f.read_bytes() for f in (web / "assets").glob("*.js")]
for needle in (b"BookserPageReader", b"retell/material"):
    if not any(needle in chunk for chunk in chunks):
        problems.append("Missing local reader or editorial material route")
for needle in (b"books/ocr", b"books/proofread", b"books/cover", b"shyraq/chat", b"api.openai.com", b"generativelanguage.googleapis.com"):
    if any(needle in chunk for chunk in chunks):
        problems.append("Unexpected cloud route in the bundled web app")
if hashlib.sha256((web / "shyrak/intro-story-ru.m4a").read_bytes()).hexdigest() != "9cad0768ebda90e3c1cf89cdc077e70e674120ea1ffa966b61c4df99542354ab":
    problems.append("Incorrect Russian intro audio")
# Check the built app, including web chunks produced by the iOS build.
for product in (b"bookser_pro_monthly", b"bookser_class_monthly", b"bookser_school_monthly"):
    if not any(product in chunk for chunk in chunks):
        problems.append("Missing StoreKit product in iOS web bundle: " + product.decode())
for url in (b"https://aza9908.github.io/readaloud/bookser/privacy.html",
            b"https://aza9908.github.io/readaloud/bookser/terms.html"):
    if not any(url in chunk for chunk in chunks):
        problems.append("Unexpected or missing Bookser policy URL: " + url.decode())
privacy = Path(app) / "PrivacyInfo.xcprivacy"
if privacy.is_file():
    import plistlib
    data = plistlib.loads(privacy.read_bytes()).get("NSPrivacyCollectedDataTypes", [])
    purchases = [entry for entry in data if entry.get("NSPrivacyCollectedDataType") == "NSPrivacyCollectedDataTypePurchaseHistory"]
    if len(purchases) != 1 or purchases[0].get("NSPrivacyCollectedDataTypeLinked") is not True or \
            purchases[0].get("NSPrivacyCollectedDataTypeTracking") is not False or \
            purchases[0].get("NSPrivacyCollectedDataTypePurposes") != ["NSPrivacyCollectedDataTypePurposeAppFunctionality"]:
        problems.append("Verify the education purchase-history disclosure in the compiled privacy manifest")
print("\n## Checks\n")
print("\n".join(f"- FAIL: {p}" for p in problems) if problems else "- all release checks passed")
sys.exit(1 if problems else 0)
