// Packs the built public site into dist/ so the VPS behind bookser.airl.kz can fetch the same
// build from the Firebase mirror with one curl. Only the public web app goes in: the site is
// served to everyone anyway. Server code is never published this way.
// Runs after `npm run build` only in GitHub Actions.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.env.GITHUB_ACTIONS !== "true") process.exit(0);
const root = new URL("..", import.meta.url).pathname;
const stage = mkdtempSync(join(tmpdir(), "bookser-web-"));
cpSync(join(root, "dist"), join(stage, "web"), { recursive: true });
const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root }).toString().trim();
execFileSync("tar", ["-czf", join(root, "dist", "bookser-web.tar.gz"), "-C", stage, "web"]);
rmSync(stage, { recursive: true, force: true });
console.log(`Packed the public site as /bookser-web.tar.gz (${sha})`);
