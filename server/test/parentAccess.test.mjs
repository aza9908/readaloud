// The family document keeps only hashes of the parent code and the recovery answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkParentAccess, createStore, openDatabase, recoveryQuestions, RequestError } from "../store.mjs";

const hash = "0123456789abcdef".repeat(4);
const uid = "family";
const set = (data, merge = true) => ({ kind: "set", path: `users/${uid}`, data, merge });

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "bookser-parent-access-"));
  const db = openDatabase(join(dir, "test.sqlite"));
  t.after(async () => { db.close(); await rm(dir, { recursive: true, force: true }); });
  return createStore(db);
}

test("the question list matches the client module", () => {
  const client = readFileSync(new URL("../../src/lib/parentGate.ts", import.meta.url), "utf8");
  const match = /RECOVERY_QUESTIONS = \[([^\]]+)\]/.exec(client);
  assert.ok(match);
  assert.deepEqual(match[1].split(",").map(s => s.trim().replace(/"/g, "")), recoveryQuestions);
});

test("code hash and recovery answer are stored and merged independently", async t => {
  const store = await fixture(t);
  store.commit(uid, [], [set({ parentPinHash: hash })]);
  store.commit(uid, [], [set({ parentRecovery: { question: "birth-city", answerHash: hash } })]);
  const { data } = store.document(uid, `users/${uid}`);
  assert.equal(data.parentPinHash, hash);
  assert.deepEqual(data.parentRecovery, { question: "birth-city", answerHash: hash });
  // Resetting the code keeps the question, so the next reset still has a path.
  store.commit(uid, [], [set({ parentPinHash: null })]);
  assert.deepEqual(store.document(uid, `users/${uid}`).data, { parentPinHash: null, parentRecovery: { question: "birth-city", answerHash: hash } });
});

test("a plain-text code or answer is refused", async t => {
  const store = await fixture(t);
  for (const data of [
    { parentPinHash: "1234" },
    { parentPinHash: hash.toUpperCase() },
    { parentRecovery: { question: "birth-city", answerHash: "astana" } },
    { parentRecovery: { question: "pet-name", answerHash: hash } },
    { parentRecovery: "birth-city" },
  ]) {
    assert.throws(() => store.commit(uid, [], [set(data)]), error => error instanceof RequestError && error.status === 400, JSON.stringify(data));
  }
  assert.equal(store.document(uid, `users/${uid}`).data, null);
  assert.doesNotThrow(() => checkParentAccess({ otherField: "fine" }));
  assert.doesNotThrow(() => checkParentAccess({ parentPinHash: null, parentRecovery: null }));
});

test("another family cannot read the hashes", async t => {
  const store = await fixture(t);
  store.commit(uid, [], [set({ parentPinHash: hash })]);
  assert.throws(() => store.document("neighbour", `users/${uid}`), error => error.status === 403);
});
