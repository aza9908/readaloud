const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { parseEnv } = require("node:util");

const config = parseEnv(readFileSync(".env.production", "utf8"));
assert.equal(config.VITE_FIREBASE_PROJECT_ID, "readai-4f87b");
const origin = "https://bookser.airl.kz";

async function post(url, data, headers = {}) {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data), signal: AbortSignal.timeout(30000),
  });
  return { status: response.status, data: await response.json() };
}

const identity = (action, data) => post(
  "https://identitytoolkit.googleapis.com/v1/accounts:" + action + "?key=" + config.VITE_FIREBASE_API_KEY, data,
);

function wav(pcm) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return { mimeType: "audio/wav", audioBase64: Buffer.concat([header, pcm]).toString("base64") };
}

function fixture(name) {
  return wav(readFileSync("test/fixtures/device-speech/" + name + ".s16"));
}

async function verify() {
  const speech = origin + "/api/speech/";
  const denied = await post(speech + "transcribe", { language: "kk" });
  assert.equal(denied.status, 401);
  const { data: account } = await identity("signUp", { returnSecureToken: true });
  assert.ok(account.localId && account.idToken, "Guest sign-in failed");
  const headers = { Authorization: "Bearer " + account.idToken, Origin: origin };
  try {
    const invalid = await post(speech + "transcribe", { language: "kk", mimeType: "audio/wav", audioBase64: "bad" }, headers);
    assert.equal(invalid.status, 400);
    const cases = [
      ["kk", "kazakh-target-fast", /ағаларын(?!\p{L})/u],
      ["kk", "kazakh-target-normal", /ағаларын іздеуге шығады/u],
      ["kk", "kazakh-target-slow", /ағаларын(?!\p{L})/u],
      ["kk", "retell-kk", /құстарда динозавр/iu],
      ["ru", "fluent-ru", /[а-яё]{3}/iu],
      ["en", "fluent-en", /communication/iu],
    ];
    for (const [language, name, expected] of cases) {
      const started = performance.now();
      const result = await post(speech + "transcribe", { language, ...fixture(name) }, headers);
      assert.equal(result.status, 200, result.data.code);
      assert.match(result.data.transcript.toLowerCase(), expected, name);
      console.log(name, Math.round(performance.now() - started) + " ms", result.data.transcript);
    }
    const wrong = await post(speech + "transcribe", { language: "kk", ...fixture("kazakh-wrong-ending") }, headers);
    assert.equal(wrong.status, 200);
    assert.doesNotMatch(wrong.data.transcript.toLowerCase(), /ағаларын(?!\p{L})/u);
    const russian = (name) => post(speech + "reading", { language: "ru", ...fixture(name) }, headers);
    const spoken = await russian("russian-na");
    assert.equal(spoken.status, 200);
    assert.match(spoken.data.text, /^на заводе(?:\s|$)/u);
    const omitted = await russian("russian-no-na");
    assert.equal(omitted.status, 200);
    assert.doesNotMatch(omitted.data.text, /(?:^|\s)на(?:\s|$)/u);
    const silent = await post(speech + "transcribe", { language: "kk", ...wav(Buffer.alloc(16000)) }, headers);
    assert.deepEqual(silent, { status: 200, data: { transcript: "" } });
    const pronunciation = await post(speech + "pronunciation", { language: "en", word: "book", ...fixture("book") }, headers);
    assert.equal(pronunciation.status, 200, pronunciation.data.code);
    assert.equal(pronunciation.data.status, "matched");
    console.log("Guest transcription, a wrong ending, silence and phonetic practice verified.");
  } finally {
    const deleted = await identity("delete", { idToken: account.idToken });
    assert.equal(deleted.status, 200, "Guest clean-up failed");
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
