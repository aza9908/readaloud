import assert from "node:assert/strict";
import test from "node:test";
import { atomic, createStore, openDatabase } from "../store.mjs";

const rank = "leaderboard/shared";
const profile = uid => `users/${uid}/profiles/shared`;
const privateRow = { name: "Reader A", avatar: "custom", coins: 123 };
const forbidden = error => error.status === 403;

function fixture(t) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const tree = createStore(db);
  const set = (uid, path, data) => tree.commit(uid, [], [{ kind: "set", path, data }]);
  const add = uid => set(uid, profile(uid), { name: uid });
  const legacy = () => db.prepare("INSERT INTO documents VALUES (?, 'leaderboard', NULL, ?, 1)")
    .run(rank, JSON.stringify(privateRow));
  const erase = uid => atomic(db, () => tree.erase(uid));
  function checkPrivate(uid) {
    const row = tree.document(uid, rank);
    assert.match(row.data.name, /^Bookser · /);
    assert.notEqual(row.data.avatar, privateRow.avatar);
    assert.equal(row.data.coins, privateRow.coins);
    assert.equal("owner" in row, false);
    assert.deepEqual(tree.collection(uid, { path: "leaderboard" }), [row]);
    assert.deepEqual(tree.collection(uid, { path: "leaderboard", filters: [{ field: "name", value: privateRow.name }] }), []);
    for (const kind of ["set", "update", "delete"]) {
      assert.throws(() => tree.commit(uid, [], [{ kind, path: rank, data: { coins: 0 } }]), forbidden);
    }
  }
  return { tree, set, add, legacy, erase, checkPrivate };
}

test("bound rank belongs to the writing family despite matching profile IDs", t => {
  const { tree, set, add, erase, checkPrivate } = fixture(t);
  add("a");
  add("b");
  set("a", rank, { ...privateRow, owner: "b" });
  checkPrivate("b");
  erase("b");
  assert.deepEqual(tree.document("a", rank).data, privateRow);
  assert.deepEqual(tree.collection("a", { path: "leaderboard" })[0].data, privateRow);
  erase("a");
  assert.equal(tree.document("b", rank).data, null);
});

test("legacy rank stays with its unique family when another profile appears", t => {
  const { tree, add, legacy, erase, checkPrivate } = fixture(t);
  add("a");
  legacy();
  assert.deepEqual(tree.document("a", rank).data, privateRow);
  add("b");
  checkPrivate("b");
  tree.commit("a", [], [{ kind: "update", path: rank, data: { coins: 124 } }]);
  erase("b");
  assert.equal(tree.document("a", rank).data.coins, 124);
  erase("a");
  assert.equal(tree.document("b", rank).data, null);
});

test("unbound legacy rank with no matching family cannot be claimed", t => {
  const { add, legacy, checkPrivate } = fixture(t);
  legacy();
  add("b");
  checkPrivate("b");
});

for (const deletion of ["profile", "account"]) {
  test(`ambiguous legacy rank stays masked across ${deletion} deletion`, t => {
    const { tree, add, legacy, erase, checkPrivate } = fixture(t);
    add("a");
    add("b");
    legacy();
    checkPrivate("a");
    checkPrivate("b");
    if (deletion === "account") erase("a");
    else tree.commit("a", [], [{ kind: "delete", path: profile("a") }]);
    checkPrivate("b");
  });
}

test("account removal still deletes an unmodified, unambiguous legacy rank", t => {
  const { tree, add, legacy, erase } = fixture(t);
  add("a");
  legacy();
  erase("a");
  assert.equal(tree.document("b", rank).data, null);
});
