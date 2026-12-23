// Packs the built public site into dist/ so the VPS behind bookser.airl.kz can fetch the same
// build from the Firebase mirror with one curl. Only the public web app goes in: the site is
// served to everyone anyway. Server code is never published this way.
// Runs after `npm run build` only in GitHub Actions.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
// Keep only the full film and each chapter's still. Individual cuts are editing sources.
const media = join(root, "dist", "shyrak");
for (const name of readdirSync(media)) {
  if (/^intro-[1-4]-.*\.mp4$/.test(name)) rmSync(join(media, name));
}
if (process.env.GITHUB_ACTIONS !== "true") process.exit(0);
const stage = mkdtempSync(join(tmpdir(), "bookser-web-"));
cpSync(join(root, "dist"), join(stage, "web"), { recursive: true });
const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root }).toString().trim();
execFileSync("tar", ["-czf", join(root, "dist", "bookser-web.tar.gz"), "-C", stage, "web"]);
rmSync(stage, { recursive: true, force: true });
console.log(`Packed the public site as /bookser-web.tar.gz (${sha})`);

// The VPS package is made from dist after this script runs. Keep the mode
// outside the public mirror tarball and out of Capacitor builds.
if (process.env.GITHUB_REF === "refs/heads/deploy/vps") {
  const subject = execFileSync("git", ["log", "-1", "--format=%s"], { cwd: root, encoding: "utf8" });
  const mode = subject.startsWith("[web-only] ") ? "web-only"
    : subject.startsWith("[web-data] ") ? "web-data"
    : subject.startsWith("[classroom] ") ? "classroom" : "full";
  if (mode === "classroom") {
    execFileSync(process.execPath, ["--test", "server/test/classroom.test.mjs", "server/test/classroomBilling.test.mjs",
      "server/test/rank-ownership.test.mjs", "server/test/webBooks.test.mjs"], { cwd: root, stdio: "inherit" });
    execFileSync("python3", ["-IB", "server/test/education_deploy.py"], { cwd: root, stdio: "inherit" });
    execFileSync(process.execPath, ["server/deploy/education-pack.mjs"], { cwd: root, stdio: "inherit" });
  }
  if (mode === "web-data") {
    // The VPS packer excludes server/test. Transfer only the synthetic OCR check.
    cpSync(join(root, "server/test/localOcr.test.mjs"), join(root, "server/deploy/ocr-check.mjs"));
  }
  writeFileSync(join(root, "dist", ".bookser-release-mode"), mode);
  console.log("VPS release mode:", mode);
}
