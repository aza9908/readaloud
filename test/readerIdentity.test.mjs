import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";
import * as types from "../src/lib/types.ts";
import * as readingLevel from "../src/lib/readingLevel.ts";
import * as progress from "../src/shyrak/progress.ts";

const source = name => transformSync(readFileSync(new URL("../src/lib/" + name + ".ts", import.meta.url), "utf8"),
  { loader: "ts", format: "cjs" }).code;
const client = source("bookserStore"), library = source("firestore");
const uid = "fictional-family";

// Run Bookser's real client, transactions and SQLite store without HTTP, Firebase or a model.
function family(file) {
  const db = openDatabase(file);
  const store = createStore(db);
  const dependencies = {
    "./types": types, "./readingLevel": readingLevel, "../shyrak/progress": progress,
    "./localData": { LOCAL_DATA: true, LocalDataError: RequestError,
      async localRequest(route, data) {
        assert.equal(route, "store");
        if (data.kind === "read") return store.document(uid, data.path);
        if (data.kind === "query") return store.collection(uid, data.query);
        assert.equal(data.kind, "commit");
        return store.commit(uid, data.reads, data.writes);
      },
    },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, { module, require: name => dependencies[name] ?? {}, crypto, AbortController,
      window: { setTimeout, clearTimeout }, document: { hidden: false } });
    return module.exports;
  }
  dependencies["./bookserStore"] = load(client);
  return { api: load(library), close: () => db.close() };
}

for (const [language, name] of [["ru", "Лисёнок"], ["kk", "Қонжық"], ["en", "Starlight"]]) {
  test(language + ": same-name readers keep separate identities, wallets and leaderboard ranks across restart", async t => {
    const dir = mkdtempSync(join(tmpdir(), "bookser-identity-"));
    const file = join(dir, "family.sqlite");
    let app;
    t.after(() => {
      app?.close();
      rmSync(dir, { recursive: true, force: true });
    });
    app = family(file);
    const create = avatar => app.api.createProfile(uid, { name, avatar, age: 9, defaultLanguage: language });
    const first = await create("fox"), second = await create("lion");
    assert.notEqual(first, second);
    const award = async (id, match, coins, expected = coins) =>
      assert.equal((await app.api.awardMatchCoins(uid, id, match, coins)).awarded, expected);
    await award(first, "round-one", 7);
    await award(second, "round-one", 12);
    const fox = { profileId: first, name, avatar: "fox", coins: 7 };
    const lion = { profileId: second, name, avatar: "lion", coins: 12 };
    async function check(expected) {
      assert.deepEqual(structuredClone(await app.api.getLeaderboard()), expected);
      assert.deepEqual(structuredClone(await app.api.getLeaderboard(1)), expected.slice(0, 1));
      for (const row of expected) {
        const profile = await app.api.getProfile(uid, row.profileId);
        assert.deepEqual({ profileId: profile.id, name: profile.name, avatar: profile.avatar, coins: profile.coins }, row);
        assert.equal(profile.defaultLanguage, language);
      }
    }
    await check([lion, fox]);
    app.close();
    app = undefined;
    app = family(file);
    await check([lion, fox]);
    await award(first, "round-one", 7, 0);
    await award(first, "round-two", 10);
    await check([{ ...fox, coins: 17 }, lion]);
  });
}
