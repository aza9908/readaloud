const test = require("node:test");
const assert = require("node:assert/strict");
const { readAudio, decodeAudio } = require("../audio");

function wav(seconds) {
  const frames = Math.round(seconds * 16000);
  const bytes = Buffer.alloc(44 + 2 * frames);
  bytes.write("RIFF"); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36);
  bytes.writeUInt32LE(frames * 2, 40);
  return bytes;
}

test("accepts browser container parameters and rejects unsupported types or base64", () => {
  assert.equal(readAudio({ mimeType: "audio/webm;codecs=opus", audioBase64: "YQ==" }).format, "matroska");
  for (const data of [
    { mimeType: "text/plain", audioBase64: "YQ==" },
    { mimeType: "audio/webm", audioBase64: "YQ?" },
    { mimeType: "audio/mp4", audioBase64: "A".repeat(2800000) },
  ]) assert.throws(() => readAudio(data), { code: "invalid-argument" });
});

test("counts actual PCM frames and preserves signed sample amplitudes", async () => {
  const bytes = wav(0.5);
  bytes.writeInt16LE(-16384, 44);
  const pcm = await decodeAudio({ bytes, format: "wav" });
  assert.equal(pcm.length, 8000);
  assert.equal(pcm[0], -0.5);
});

test("rejects a mislabeled clip and audio longer than 30 seconds", async () => {
  await assert.rejects(decodeAudio({ bytes: Buffer.from("bad"), format: "mov" }), { code: "invalid-argument" });
  await assert.rejects(decodeAudio({ bytes: wav(30.1), format: "wav" }), { code: "invalid-argument" });
});
