// Tests for firestore.rules on the shared collections (leaderboard, matches,
// matchQueue). Run with the emulator: `npm run test:rules`.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, deleteDoc, getDoc } from "firebase/firestore";

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-bookser-rules",
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/alice/profiles/kidA"), { name: "Аня", avatar: "fox", coins: 10 });
    await setDoc(doc(db, "users/bob/profiles/kidB"), { name: "Боря", avatar: "owl", coins: 5 });
    await setDoc(doc(db, "leaderboard/kidA"), { name: "Аня", avatar: "fox", coins: 10, updatedAt: 1 });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const row = (over = {}) => ({ name: "Аня", avatar: "fox", coins: 12, updatedAt: Date.now(), ...over });

// ── leaderboard

test("leaderboard: owner can update own row", async () => {
  await assertSucceeds(setDoc(doc(as("alice"), "leaderboard/kidA"), row(), { merge: true }));
});

test("leaderboard: owner can create a row for own new profile", async () => {
  await assertSucceeds(setDoc(doc(as("bob"), "leaderboard/kidB"), row({ name: "Боря" })));
});

test("leaderboard: another user cannot overwrite someone else's row", async () => {
  await assertFails(setDoc(doc(as("bob"), "leaderboard/kidA"), row({ coins: 999999 }), { merge: true }));
});

test("leaderboard: cannot create a row for a profile you don't own", async () => {
  await assertFails(setDoc(doc(as("bob"), "leaderboard/ghost"), row({ name: "fake" })));
});

test("leaderboard: unauthenticated users cannot read or write", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "leaderboard/kidA")));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row()));
});

test("leaderboard: any signed-in user can read", async () => {
  await assertSucceeds(getDoc(doc(as("bob"), "leaderboard/kidA")));
});

test("leaderboard: rejects bad shape (extra keys, long name, negative or float coins)", async () => {
  const db = as("alice");
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ hacked: true })));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ name: "x".repeat(41) })));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ name: "" })));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ coins: -1 })));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ coins: 1.5 })));
  await assertFails(setDoc(doc(db, "leaderboard/kidA"), row({ coins: 10000001 })));
});

test("leaderboard: only the owner can delete", async () => {
  await assertFails(deleteDoc(doc(as("bob"), "leaderboard/kidA")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "leaderboard/kidA")));
});

// ── matches

const newMatch = (uid, over = {}) => ({
  kind: "math", mode: "1v1", grade: 2, status: "waiting",
  players: [{ profileId: "p-" + uid, name: uid, avatar: "fox", team: "A", grade: 2 }],
  uids: [uid], rounds: [{ question: "1+1", options: ["2", "3"], correct: 0 }],
  currentRound: 0, roundDeadline: 0, answers: {}, createdAt: Date.now(), ...over,
});

async function seedMatch(data) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "matches/m1"), data);
  });
}

const playing = () => ({
  ...newMatch("alice"),
  status: "playing",
  players: [
    { profileId: "p-alice", name: "alice", avatar: "fox", team: "A", grade: 2 },
    { profileId: "p-bob", name: "bob", avatar: "owl", team: "B", grade: 2 },
  ],
  uids: ["alice", "bob"],
  answers: { "0:p-alice": { option: 0, ms: 900 } },
});

test("matches: creator must list only themselves in uids", async () => {
  await assertSucceeds(setDoc(doc(as("alice"), "matches/m1"), newMatch("alice")));
  await assertFails(setDoc(doc(as("alice"), "matches/m2"), newMatch("alice", { uids: ["alice", "bob"] })));
  await assertFails(setDoc(doc(as("alice"), "matches/m3"), newMatch("bob")));
});

test("matches: a new player can join a waiting match by adding themselves", async () => {
  await seedMatch(newMatch("alice"));
  const m = newMatch("alice");
  await assertSucceeds(updateDoc(doc(as("bob"), "matches/m1"), {
    players: [...m.players, { profileId: "p-bob", name: "bob", avatar: "owl", team: "B", grade: 2 }],
    uids: ["alice", "bob"],
    status: "playing",
    roundDeadline: Date.now() + 20000,
  }));
});

test("matches: joining cannot add someone else's uid or touch answers", async () => {
  await seedMatch(newMatch("alice"));
  const m = newMatch("alice");
  const extra = { profileId: "p-bob", name: "bob", avatar: "owl", team: "B", grade: 2 };
  await assertFails(updateDoc(doc(as("bob"), "matches/m1"), {
    players: [...m.players, extra], uids: ["alice", "mallory"],
  }));
  await assertFails(updateDoc(doc(as("bob"), "matches/m1"), {
    players: [...m.players, extra], uids: ["alice", "bob"], answers: { "0:p-alice": { option: 1, ms: 1 } },
  }));
});

test("matches: an outsider cannot write to a match that is already playing", async () => {
  await seedMatch(playing());
  await assertFails(updateDoc(doc(as("mallory"), "matches/m1"), { "answers.0:p-mallory": { option: 1, ms: 5 } }));
  await assertFails(updateDoc(doc(as("mallory"), "matches/m1"), { status: "finished" }));
});

test("matches: a participant can add an answer but not rewrite one", async () => {
  await seedMatch(playing());
  await assertSucceeds(updateDoc(doc(as("bob"), "matches/m1"), { "answers.0:p-bob": { option: 1, ms: 1200 } }));
  await assertFails(updateDoc(doc(as("bob"), "matches/m1"), { "answers.0:p-alice": { option: 1, ms: 1 } }));
});

test("matches: a participant can advance the round by exactly one", async () => {
  await seedMatch(playing());
  await assertSucceeds(updateDoc(doc(as("bob"), "matches/m1"), { currentRound: 1, roundDeadline: Date.now() + 20000 }));
  await seedMatch(playing());
  await assertFails(updateDoc(doc(as("bob"), "matches/m1"), { currentRound: 3 }));
});

test("matches: a participant can leave a waiting match, removing only themselves", async () => {
  const waiting = { ...playing(), status: "waiting", answers: {} };
  await seedMatch(waiting);
  await assertFails(updateDoc(doc(as("bob"), "matches/m1"), { players: [waiting.players[1]], uids: ["bob"] }));
  await assertSucceeds(updateDoc(doc(as("bob"), "matches/m1"), { players: [waiting.players[0]], uids: ["alice"] }));
});

test("matches: two children of one parent can play in the same match", async () => {
  await seedMatch(newMatch("alice"));
  const m = newMatch("alice");
  await assertSucceeds(updateDoc(doc(as("alice"), "matches/m1"), {
    players: [...m.players, { profileId: "p-alice2", name: "sib", avatar: "cat", team: "B", grade: 2 }],
    uids: ["alice", "alice"],
    status: "playing",
  }));
});

test("matches: only a participant can delete, and only while waiting", async () => {
  await seedMatch(newMatch("alice"));
  await assertFails(deleteDoc(doc(as("bob"), "matches/m1")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "matches/m1")));
  await seedMatch(playing());
  await assertFails(deleteDoc(doc(as("alice"), "matches/m1")));
});

// ── matchQueue

test("matchQueue: only an openMatchId pointer can be written", async () => {
  const db = as("alice");
  await assertSucceeds(setDoc(doc(db, "matchQueue/math-1v1"), { openMatchId: "abc" }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, "matchQueue/math-1v1"), { openMatchId: null }, { merge: true }));
  await assertFails(setDoc(doc(db, "matchQueue/math-1v1"), { openMatchId: "abc", junk: "x".repeat(1000) }));
  await assertFails(deleteDoc(doc(db, "matchQueue/math-1v1")));
});

// ── aiUsage (server-only quota counters)

test("aiUsage: clients cannot read or write quota counters", async () => {
  const db = as("alice");
  await assertFails(getDoc(doc(db, "aiUsage/alice")));
  await assertFails(setDoc(doc(db, "aiUsage/alice"), { day: "2026-01-01", count: 0 }));
});
