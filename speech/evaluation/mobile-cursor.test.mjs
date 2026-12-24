// Run after installing both app and speech dependencies:
// node --test speech/evaluation/mobile-cursor.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function run(...extra) {
  const script = fileURLToPath(new URL("./focus-stability.mjs", import.meta.url));
  const rows = JSON.parse(execFileSync(process.execPath, [
    "--import", "tsx", script, "--motion", "--steady", "--json", "--mobile=1200", ...extra,
  ], {encoding:"utf8"}));
  return Object.fromEntries(rows.map(row => [row.scenario === "silence" ? "silence" : row.language, row]));
}

test("late library responses keep every step and all credits at three speeds", () => {
  const rows = run("--check");
  // P50/P95 ceilings from the same passages and timings on ff54fca.
  for (const [language, median, tail] of [["ru",3480,4940],["kk",2302,3108],["en",3428,4384]]) {
    const r = rows[language];
    assert.equal(r.runs, 3);
    assert.ok(r.focus50ms !== null && r.focus50ms <= median);
    assert.ok(r.focus95ms !== null && r.focus95ms <= tail);
  }
});

test("ready hints reduce visible delay without changing server decisions on fluent recordings", () => {
  const args = ["--limited", "--backend", "--recordings"];
  const without = run(...args), ready = run(...args, "--cached");
  for (const language of ["ru","kk","en","silence"]) {
    const a = without[language], b = ready[language];
    for (const r of [a,b]) {
      for (const key of ["snaps","back","early","unseen","unpassed","falseCredit"]) assert.equal(r[key], 0, language + " " + key);
    }
    // The scripted server misses one word in each of the KK and EN
    // fixtures even on ff54fca. No extra miss and no credit from hints.
    assert.ok(a.missed <= (["kk","en"].includes(language) ? 1 : 0));
    for (const key of ["words","missed","verified50ms","verified95ms","finish50ms"]) assert.equal(a[key], b[key], language + " " + key);
    if (language === "silence") continue;
    assert.ok(b.focus50ms !== null && b.focus50ms < a.focus50ms && b.focus50ms < 650);
    assert.ok(b.focus95ms !== null && b.focus95ms < a.focus95ms);
  }
});
