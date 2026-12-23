// Called only for a [classroom] release. The existing workflow copies server/
// separately from dist, so the Apple server SDK never enters the public site.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
const deploy = join(root, "server/deploy");
const stage = mkdtempSync(join(tmpdir(), "bookser-education-"));
try {
  for (const name of ["package.json", "package-lock.json"]) {
    copyFileSync(join(deploy, "education-sdk", name), join(stage, name));
  }
  execFileSync("npm", ["ci", "--ignore-scripts", "--no-bin-links", "--omit=dev", "--no-audit", "--no-fund"],
    { cwd: stage, stdio: "inherit" });
  execFileSync(process.execPath, ["-e", `
    const sdk = require("@apple/app-store-server-library");
    if (!sdk.AppStoreServerAPIClient || !sdk.SignedDataVerifier?.prototype.verifyAndDecodeAppTransaction) process.exit(1);
  `], { cwd: stage, stdio: "inherit" });
  execFileSync("tar", ["-czf", join(deploy, "education-runtime.tgz"), "-C", stage, "node_modules"],
    { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  for (const name of ["bookser-speech.nginx.conf", "bookser-speech-limits.nginx.conf"]) {
    copyFileSync(join(root, "speech/deploy", name), join(deploy, name));
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
