"""Validate the exact Bookser target before accessing any Apple credential."""
import os
from pathlib import Path
import plistlib
import subprocess

TEAM = "3YM4Y4DLLQ"
BUNDLE = "kz.bookser.app"


def require(value, message):
    if not value:
        raise SystemExit(message)


def read(path):
    return plistlib.loads(path.read_bytes())


def check_app(app, version, build, signed=False):
    info = read(app / "Info.plist")
    require(info["CFBundleIdentifier"] == BUNDLE, "Unexpected bundle ID")
    require(info["CFBundleShortVersionString"] == version, "Unexpected version")
    require(info["CFBundleVersion"] == build, "Unexpected build")
    require(info["CFBundleDisplayName"] == "Bookser", "Unexpected display name")
    require((app / "GoogleService-Info.plist").is_file(), "Missing Firebase config")
    require(read(app / "GoogleService-Info.plist")["BUNDLE_ID"] == BUNDLE, "Wrong Firebase config")
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(app)], check=True)
    ent = plistlib.loads(subprocess.check_output(
        ["/usr/bin/codesign", "-d", "--entitlements", "-", "--xml", str(app)],
        stderr=subprocess.DEVNULL))
    require("Default" in ent.get("com.apple.developer.applesignin", []), "Missing Apple sign-in")
    if signed:
        require(ent.get("com.apple.developer.team-identifier") == TEAM, "Wrong signing team")
        require(ent.get("application-identifier", "").endswith("." + BUNDLE), "Wrong signed app ID")
        require(not ent.get("get-task-allow", False), "Development signature cannot ship")
        require(ent.get("beta-reports-active") is True, "Missing App Store beta entitlement")


def prepare(archive, version, build, delivery):
    require(delivery in ("check", "sign", "testflight"), "Invalid delivery mode")
    meta = read(archive / "Info.plist")
    props = meta["ApplicationProperties"]
    require(props["ApplicationPath"] == "Applications/App.app", "Unexpected app path")
    require(props["CFBundleIdentifier"] == BUNDLE, "Unexpected archive app ID")
    require(props["CFBundleShortVersionString"] == version, "Mismatched archive version")
    require(props["CFBundleVersion"] == build, "Mismatched archive build")
    require(not props.get("Team") or props["Team"] == TEAM, "Wrong archive team")
    check_app(archive / "Products/Applications/App.app", version, build)
    # Same Organizer metadata as the working Bookser 21 handoff. The ad hoc
    # signature is only a carrier for entitlements, never a distribution signature.
    props["Team"] = TEAM
    (archive / "Info.plist").write_bytes(plistlib.dumps(meta))
    options = dict(method="app-store-connect", teamID=TEAM, signingStyle="automatic",
                   destination="upload" if delivery == "testflight" else "export",
                   manageAppVersionAndBuildNumber=False, uploadSymbols=True)
    (archive.parent / "ExportOptions.plist").write_bytes(plistlib.dumps(options))
    print(f"Bookser {version} ({build}) verified. Export mode: {delivery}.")


if __name__ == "__main__":
    out = Path(os.environ["OUT"])
    version = os.environ["IOS_VERSION"]
    build = os.environ["BUILD_NUMBER"]
    if os.environ.get("VERIFY_SIGNED_APP"):
        check_app(Path(os.environ["VERIFY_SIGNED_APP"]), version, build, signed=True)
    else:
        prepare(out / "Bookser.xcarchive", version, build, os.environ["DELIVERY"])
