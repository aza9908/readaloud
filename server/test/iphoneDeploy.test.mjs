import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url));
function run(t, command, initial, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "bookser-iphone-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "config");
  writeFileSync(file, initial);
  const result = spawnSync("bash", ["-eu", "-c",
    'source server/deploy/iphone.sh; chown() { :; }; ' + command + ' "$1"', "deploy", file],
    { cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
  return { ...result, contents: readFileSync(file, "utf8"), mode: statSync(file).mode & 0o777 };
}

test("the original generic assets location gains a dedicated iPhone speech rule, only once", t => {
  const site = readFileSync(join(root, "deploy/bookser.airl.kz.conf"), "utf8");
  const legacy = site.replace(/    location \^~ \/assets\/speech\/ \{[^}]*\}\n/, "");
  assert.notEqual(site, legacy);
  for (const initial of [legacy, site, site.replace("location ^~ /assets/speech/", "location /assets/speech/")]) {
    const result = run(t, "bookser_model_location", initial);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, initial === legacy ? site : initial);
    assert.equal(result.stdout.match(/add_header Access-Control-Allow-Origin/g).length, 1);
    assert.match(result.stdout, /location \^?~? ?\/assets\/speech\/ \{\s*add_header Access-Control-Allow-Origin "capacitor:\/\/localhost";/);
  }
});

test("empty settings preserve server keys, new settings stay private and never reach logs", t => {
  const original = "UNRELATED=kept\nREVENUECAT_SECRET_API_KEY=installed\n";
  assert.equal(run(t, "install_bookser_keys", original).contents, original);
  const input = { REVENUECAT_WEBHOOK_AUTH: "Bearer fixture-with-spaces", REVENUECAT_SECRET_API_KEY: "test-key" };
  const result = run(t, "install_bookser_keys", original, input);
  assert.equal(result.status, 0);
  assert.equal(result.mode, 0o600);
  assert.equal(result.contents, "UNRELATED=kept\nREVENUECAT_SECRET_API_KEY='test-key'\nREVENUECAT_WEBHOOK_AUTH='Bearer fixture-with-spaces'\n");
  assert.doesNotMatch(result.stdout + result.stderr, /fixture-with-spaces|test-key/);
  assert.notEqual(run(t, "install_bookser_keys", original, { REVENUECAT_WEBHOOK_AUTH: "a\nb" }).status, 0);
});

test("trim clipboard whitespace around HTTP credentials and rotate them together", t => {
  const original = "EXTRA=keep\nREVENUECAT_SECRET_API_KEY=old\nREVENUECAT_WEBHOOK_AUTH=old\n";
  const input = { REVENUECAT_SECRET_API_KEY: "  fixture-key\r\n", REVENUECAT_WEBHOOK_AUTH: "Bearer fixture-token\n" };
  const result = run(t, "install_bookser_keys", original, input);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.contents, "EXTRA=keep\nREVENUECAT_SECRET_API_KEY='fixture-key'\nREVENUECAT_WEBHOOK_AUTH='Bearer fixture-token'\n");
  assert.doesNotMatch(result.stdout + result.stderr, /fixture-key|fixture-token/);
  for (const invalid of ["first\nsecond", "first\rsecond", "\n \r"]) {
    const fail = run(t, "install_bookser_keys", original, { ...input, REVENUECAT_WEBHOOK_AUTH: invalid });
    assert.notEqual(fail.status, 0);
    assert.equal(fail.contents, original);
    assert.doesNotMatch(fail.stdout + fail.stderr, /first|second|fixture-key/);
  }
});
