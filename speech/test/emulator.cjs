// Run against local Firebase emulators with a public FLEURS WAV. No production hosts are accepted.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const project = "demo-bookser";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const functionHost = process.env.BOOKSER_FUNCTIONS_EMULATOR || "127.0.0.1:5001";
for (const host of [authHost, firestoreHost, functionHost]) assert.match(host ?? "", /^127\.0\.0\.1:\d+$/);
const db = getFirestore(initializeApp({ projectId: project }));
const url = "http://" + functionHost + "/" + project + "/europe-west1/transcribeKazakh";

async function signup() {
  const res = await fetch("http://" + authHost + "/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ returnSecureToken: true }),
  });
  assert.equal(res.status, 200);
  return res.json();
}
function encode(args) {
  const p = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", ...args, "pipe:1"], { maxBuffer: 3000000 });
  assert.equal(p.status, 0, p.stderr?.toString());
  return p.stdout.toString("base64");
}
function post(token, data) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  return fetch(url, { method: "POST", headers, body: JSON.stringify({ data }) }).then(res => res.json());
}

async function run() {
  const wav = process.argv[2];
  assert.ok(wav, "Pass FLEURS test/10928023288567270231.wav");
  const family = await signup();
  const other = await signup();
  const profileId = randomUUID();
  const profile = db.doc("users/" + family.localId + "/profiles/" + profileId);
  const usage = db.doc("bookserSpeechUsage/" + family.localId + "/months/" + new Date().toISOString().slice(0, 7));
  const base = { profileId, language: "kk", mimeType: "audio/webm;codecs=opus",
    audioBase64: encode(["-i", wav, "-c:a", "libopus", "-f", "webm"]), durationSec: 0 };
  await profile.set({ name: "Test reader" });
  assert.equal((await post(null, base)).error.status, "UNAUTHENTICATED");
  assert.equal((await post(family.idToken, base)).error.status, "PERMISSION_DENIED");
  await profile.update({ kazakhSpeechOptIn: true });
  assert.equal((await post(other.idToken, base)).error.status, "PERMISSION_DENIED");
  assert.equal((await post(family.idToken, { ...base, language: "ru" })).error.status, "INVALID_ARGUMENT");
  const silent = encode(["-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "1", "-f", "wav"]);
  const quiet = await post(family.idToken, { ...base, mimeType: "audio/wav", audioBase64: silent });
  assert.equal(quiet.result?.transcript, "", JSON.stringify(quiet));
  assert.equal((await usage.get()).exists, false);
  const mp4 = encode(["-i", wav, "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4"]);
  for (const data of [base, { ...base, mimeType: "audio/mp4", audioBase64: mp4 }]) {
    const reply = await post(family.idToken, data);
    assert.equal(reply.result?.ok, true, JSON.stringify(reply));
    assert.match(reply.result.transcript, /адамдар арасындағы байланыс/u);
  }
  assert.ok((await usage.get()).get("usedSec") >= 26, "Server charges decoded frames despite durationSec=0");
  const rights = await fetch("http://" + firestoreHost + "/v1/projects/" + project + "/databases/(default)/documents/" + usage.path, {
    method: "PATCH", headers: { Authorization: "Bearer " + family.idToken, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { usedSec: { integerValue: "0" } } }),
  });
  assert.equal(rights.status, 403);
  await usage.set({ usedSec: 3600 - 13 });
  const last = await Promise.all([post(family.idToken, base), post(family.idToken, base)]);
  assert.equal(last.filter(r => r.result?.ok).length, 1);
  assert.equal(last.filter(r => r.error?.status === "RESOURCE_EXHAUSTED").length, 1);
  assert.equal((await usage.get()).get("usedSec"), 3600);
  await profile.update({ kazakhSpeechOptIn: false });
  assert.equal((await post(family.idToken, base)).error.status, "PERMISSION_DENIED");
  console.log("Passed authenticated WebM and fragmented MP4 inference, silence, family isolation, protected monthly limits and revocation.");
}

run().then(() => db.terminate()).catch(async error => { console.error(error); await db.terminate(); process.exitCode = 1; });
