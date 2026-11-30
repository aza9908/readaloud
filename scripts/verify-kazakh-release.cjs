const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { parseEnv } = require("node:util");
const speechRequire = createRequire(resolve("speech/package.json"));
const { initializeApp } = speechRequire("firebase-admin/app");
const { getFirestore } = speechRequire("firebase-admin/firestore");
const project = "readai-4f87b";
const url = "https://europe-west1-" + project + ".cloudfunctions.net/transcribeKazakh";
const config = parseEnv(readFileSync(".env.production", "utf8"));
assert.equal(config.VITE_FIREBASE_PROJECT_ID, project);

async function post(url, data, headers = {}) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data), signal: AbortSignal.timeout(90000) });
  if (!res.headers.get("content-type")?.includes("application/json")) throw Error("Unexpected HTTP " + res.status);
  return res.json();
}
const identity = (action, data) => post("https://identitytoolkit.googleapis.com/v1/accounts:" + action + "?key=" + config.VITE_FIREBASE_API_KEY, data);

async function verify() {
  const db = getFirestore(initializeApp({ projectId: project }));
  const base = { language: "kk", profileId: "release-probe", mimeType: "audio/mp4" };
  assert.equal((await post(url, { data: base })).error?.status, "UNAUTHENTICATED");
  const encoded = execFileSync("ffmpeg", ["-v", "error", "-i", process.argv[2], "-c:a", "aac",
    "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]).toString("base64");
  const account = await identity("signUp", { returnSecureToken: true });
  if (!account.localId || !account.idToken) throw Error("Could not create release test account: " + account.error?.message);
  const profile = db.doc("users/" + account.localId + "/profiles/release-probe");
  const counter = db.doc("bookserSpeechUsage/" + account.localId);
  try {
    await profile.create({ name: "Release test", kazakhSpeechOptIn: true });
    const result = await post(url, { data: { ...base, audioBase64: encoded } }, { Authorization: "Bearer " + account.idToken });
    assert.equal(result.result?.ok, true, result.error?.status);
    assert.match(result.result.transcript, /құрылыс орындарын граффити/u);
    await profile.update({ kazakhSpeechOptIn: false });
    assert.equal((await post(url, { data: base }, { Authorization: "Bearer " + account.idToken })).error?.status, "PERMISSION_DENIED");
    console.log("Production recognized the public Kazakh clip and respected revocation.");
  } finally {
    try {
      await Promise.all([profile.delete(), db.recursiveDelete(counter)]);
    } finally {
      const deleted = await identity("delete", { idToken: account.idToken });
      assert.ok(!deleted.error, deleted.error?.message);
      await db.terminate();
    }
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
