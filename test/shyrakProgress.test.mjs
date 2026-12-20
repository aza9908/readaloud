import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";
import { saveCheckpoint } from "../server/checkpoint.mjs";
import * as verified from "../server/verified-words.mjs";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";
import * as readingLevel from "../src/lib/readingLevel.ts";
import * as coins from "../src/lib/coins.ts";
import * as progress from "../src/shyrak/progress.ts";
import { levelAward, levelFor, levelSpan, rankFor, xpFor, LEVEL_BONUS_COINS } from "../src/shyrak/progress.ts";

test("level 1 is 0 / 30, then the spans grow by 20", () => {
  assert.deepEqual(levelFor(0), { level: 1, rank: 0, xp: 0, from: 0, to: 30 });
  assert.equal(levelFor(29).level, 1);
  assert.equal(levelFor(30).level, 2);
  assert.equal(levelFor(30).to, 30 + levelSpan(2));
  assert.equal(levelFor(30 + 50).level, 3);
});

test("ranks follow levels and XP never goes negative", () => {
  assert.deepEqual([1, 3, 5, 8, 12, 40].map(rankFor), [0, 1, 2, 3, 4, 4]);
  assert.equal(levelFor(-5).xp, 0);
  assert.equal(levelFor(Number.NaN).level, 1);
  assert.equal(xpFor({ totalWords: 149 }), 29);
  assert.equal(xpFor({}), 0);
});

test("level bonuses start at the next threshold, even on a pre-existing account", () => {
  assert.equal(LEVEL_BONUS_COINS, 10);
  assert.equal(levelAward({ totalWords: 149 }, 149), null);
  assert.deepEqual(levelAward({ totalWords: 149 }, 150), { fromLevel: 1, level: 2, totalWords: 150, coins: 10 });
  assert.equal(levelAward({ totalWords: 400 }, 401), null);
  assert.deepEqual(levelAward({ totalWords: 749 }, 750), { fromLevel: 3, level: 4, totalWords: 750, coins: 10 });
});

test("long saves pay all crossed levels once, spending or a restored bookmark cannot replay them", () => {
  const earned = levelAward({ totalWords: 51, levelRewardedThrough: 1 }, 750);
  assert.deepEqual(earned, { fromLevel: 1, level: 4, totalWords: 750, coins: 30 });
  const spent = { totalWords: 750, levelRewardedThrough: earned.level, coins: 0 };
  for (const words of [0, 149, 150, 750, 1199]) assert.equal(levelAward(spent, words), null);
  assert.equal(levelAward(spent, 1200).coins, 10);
  assert.equal(levelAward({ totalWords: 100, levelRewardedThrough: 99 }, 999999), null);
});

// Run the production client transaction, conflict retry and VPS checkpoint
// against an isolated in-memory database. Only replace the network boundary.
const source = name => transformSync(readFileSync(new URL("../src/lib/" + name + ".ts", import.meta.url), "utf8"),
  { loader: "ts", format: "cjs" }).code;
const client = source("bookserStore"), library = source("firestore");
const uid = "test-family", pid = "reader", path = "users/" + uid + "/profiles/" + pid;
const book = { id: "book", title: "Тест", language: "ru", pages: ["Один два три"] };
function family(t, totalWords) {
  const db = openDatabase(":memory:"), store = createStore(db);
  t.after(() => db.close());
  const document = { hidden: false }, calls = [];
  store.commit(uid, [], [{ kind: "set", path, data: { totalWords, coins: 25, coinsToday: 400, age: 9 } }]);
  const dependencies = {
    "../shyrak/progress": progress, "./readingLevel": readingLevel, "./coins": coins,
    "../../server/verified-words.mjs": verified,
    "./localData": { LOCAL_DATA: true, LocalDataError: RequestError,
      async localRequest(route, data, _signal, keepalive) {
        calls.push(route);
        if (route === "checkpoint") {
          assert.equal(keepalive, true);
          return saveCheckpoint(store, uid, data);
        }
        assert.equal(route, "store");
        if (data.kind === "read") return store.document(uid, data.path);
        if (data.kind === "query") return store.collection(uid, data.query);
        return store.commit(uid, data.reads, data.writes);
      },
    },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, { module, require: name => dependencies[name] ?? {}, crypto, AbortController,
      window: { setTimeout, clearTimeout }, document });
    return module.exports;
  }
  dependencies["./bookserStore"] = load(client);
  const api = load(library);
  return { api, document, calls, profile: () => store.document(uid, path).data,
    open: (story = book) => api.openReadingSession(uid, pid, story),
    save: (session, positions, time, hint) => api.saveSessionProgress(uid, pid, session.id, {
      currentPage: 0, currentWordIndex: 3, durationMs: 1200, wpm: 100, wordsRead: 9000, verifiedPages: { 0: positions },
    }, time, hint) };
}

test("two simultaneous reading saves and a replay yield one bonus, even on a pre-existing profile", async t => {
  const f = family(t, 749), session = await f.open();
  assert.equal(f.profile().levelRewardedThrough, 3);
  assert.equal(f.profile().coins, 25);
  assert.equal(await f.save(session, [], 100), null, "cursor and raw wordsRead cannot award XP");
  const pay = () => f.save(session, [0, 0], 101, { before: 749, added: 1, paid: 3 });
  const results = await Promise.all([pay(), pay()]);
  assert.deepEqual(results.filter(Boolean).map(award => [award.level, award.coins]), [[4, 10]]);
  assert.equal(await pay(), null);
  assert.equal(await f.save(session, [0, 1], 99), null, "out-of-order save");
  assert.equal(f.profile().totalWords, 750);
  assert.equal(f.profile().coins, 35);
  assert.equal(f.profile().coinsToday, 400, "the level bonus is separate from word pricing");
  assert.equal(f.profile().levelRewardedThrough, 4);
  const page = () => f.api.awardPage(uid, pid, session.id, book.id, 0);
  const paid = await page();
  assert.equal(f.profile().coins, 35 + paid.coins);
  assert.equal((await page()).coins, 0);
});

test("an iOS background checkpoint survives closing and recovers the award once on reopening", async t => {
  const f = family(t, 148), session = await f.open();
  f.calls.length = 0;
  await f.save(session, [0], 100, { before: 148, added: 1 });
  f.document.hidden = true;
  await f.save(session, [0, 1], 101, { before: 148, added: 2 });
  assert.deepEqual(f.calls, ["checkpoint", "checkpoint"]);
  assert.equal(f.profile().totalWords, 150);
  assert.equal(f.profile().coins, 25);
  f.document.hidden = false;
  const profiles = await Promise.all([f.api.getProfile(uid, pid), f.api.getProfile(uid, pid)]);
  assert.deepEqual(profiles.map(p => p.coins), [35, 35]);
  assert.equal(f.profile().coins, 35);
  assert.equal((await f.open()).id, session.id);
  assert.equal(await f.save(session, [0, 1, 2], 102, { before: 150, added: 1, paid: 2 }), null);
  assert.equal(f.profile().totalWords, 151);
  assert.equal(f.profile().coins, 35);
});

test("iOS pagehide before visibility changes uses one keepalive even at the threshold", async t => {
  const f = family(t, 149), session = await f.open();
  f.calls.length = 0;
  await f.save(session, [0], 101, { before: 149, added: 1, background: true });
  assert.deepEqual(f.calls, ["checkpoint"]);
  assert.equal((await f.api.getProfile(uid, pid)).coins, 35);
});

test("two different books cross together, concurrent profile subscriptions settle the balance once", async t => {
  const f = family(t, 148);
  const [a, b] = await Promise.all([f.open(), f.open({ ...book, id: "second-book" })]);
  await Promise.all([a, b].map(s => f.save(s, [0], 101, { before: 148, added: 1 })));
  assert.equal(f.profile().totalWords, 150);
  assert.equal(f.profile().coins, 25);
  const stop = [0, 1].map(() => f.api.watchProfiles(uid, () => {}));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.profile().coins, 35);
    assert.equal(f.profile().levelRewardedThrough, 2);
  } finally { stop.forEach(unsubscribe => unsubscribe()); }
  // Allow a conflicting writer to retry after the client backoff.
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(f.profile().coins, 35);
});

test("a syllable, a pause, then the complete word and a repeated save only advance once", async t => {
  const f = family(t, 149), session = await f.open({ ...book, pages: ["Мама дома"] });
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(["Мама", "дома"], 0, "ru");
  const partial = cursor.confirm("ма", false, false);
  assert.equal(partial.matched, 0);
  await f.save(session, [], 100, { before: 149, added: partial.matched });
  assert.equal(f.profile().totalWords, 149);
  assert.equal(f.profile().coins, 25);
  const complete = cursor.confirm("мама");
  assert.equal(complete.matched, 1);
  const hint = { before: 149, added: complete.matched };
  assert.equal((await f.save(session, [0], 101, hint)).coins, 10);
  assert.equal(await f.save(session, [0], 102, hint), null);
  assert.equal(f.profile().totalWords, 150);
  assert.equal(f.profile().coins, 35);
});
