const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { syllableSegments, END_PAD } = require("../syllable-align");

/**
 * Shyraq's recorded lines (src/assets/guide) must end in quiet. Owner review 2026-12-10: "иногда
 * Шырак не договаривает свои слова". The Kazakh and English clips ended on their last letter with
 * no silence after it, so the end of the word was lost whenever a sound or the microphone followed
 * (on iPhone the switch to recording drops ~200 ms of output). Each clip now ends with >= 250 ms of
 * quiet; the app adds the same pad to synthesised lines (useGuideVoice withTail).
 */
const ffmpeg = process.env.BOOKSER_FFMPEG || "ffmpeg";
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const guide = path.join(__dirname, "..", "..", "src", "assets", "guide");
const lines = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "src", "lib", "guideLines.json"), "utf8"));
const RATE = 16000;
const FRAME = RATE / 100; // 10 ms

/** Loudness of each 10 ms of a clip, in dBFS. */
function levels(file) {
  const run = spawnSync(ffmpeg, ["-v", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "pipe:1"], { maxBuffer: 1e8 });
  assert.equal(run.status, 0, "ffmpeg decodes " + path.basename(file));
  const pcm = run.stdout;
  const out = [];
  for (let at = 0; at + FRAME * 2 <= pcm.length; at += FRAME * 2) {
    let energy = 0;
    for (let i = 0; i < FRAME; i++) { const v = pcm.readInt16LE(at + i * 2) / 32768; energy += v * v; }
    out.push(10 * Math.log10(energy / FRAME + 1e-12));
  }
  return out;
}

test("every guide line has a recorded clip in every language", () => {
  const files = new Set(readdirSync(guide));
  for (const [language, set] of Object.entries(lines)) {
    for (const line of Object.keys(set)) assert.ok(files.has(`${language}-${line}.mp3`), `${language}-${line}.mp3`);
  }
});

test("every recorded line ends in quiet: the last word is never cut by what comes next", { skip: !hasFfmpeg && "no ffmpeg" }, () => {
  for (const [language, set] of Object.entries(lines)) {
    for (const line of Object.keys(set)) {
      const name = `${language}-${line}.mp3`;
      const db = levels(path.join(guide, name));
      let last = db.length - 1;
      while (last >= 0 && db[last] < -45) last--;
      const quietMs = (db.length - 1 - last) * 10;
      assert.ok(last > 0, name + " has a voice");
      assert.ok(quietMs >= 200, `${name}: only ${quietMs} ms of quiet after the last word`);
      assert.ok(Math.max(...db.slice(-3)) < -60, `${name}: the clip still sounds in its last 30 ms`);
    }
  }
});

test("a syllable cut keeps a long last letter and ends with the pad", () => {
  // The last letter starts at 1.0 s and the voice says it for 0.7 s: the old 0.45 s cap clipped it.
  const spans = [{ start: 0.1, end: 0.5, lastStart: 0.4 }, { start: 0.55, end: 1.7, lastStart: 1.0 }];
  const segments = syllableSegments(spans);
  assert.ok(segments.at(-1).end >= 1.7, "the whole last letter is inside the cut: " + segments.at(-1).end);
  assert.ok(END_PAD >= 0.25);
});
