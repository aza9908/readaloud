// For every word rendered by syllables in a voice-samples run (VOICE_SAMPLES=syllables): where each
// syllable and its vowel sit in the raw with-timestamps recording, the tempo and gain each piece gets
// with the aligned-v4 cut (vowelNuclei + syllableShaping), and both cuts of the same recording as
// mp3: WORD-v3.mp3 (the common tempo, as before) and WORD-v4.mp3 (guide-voice.js cutSyllables).
//
//   node speech/evaluation/syllable-cuts.cjs SAMPLES_DIR > cuts.json
//
// syllable-vowels.py then measures the two cuts.
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { syllableSpans, vowelNuclei, syllableShaping, syllableSegments, letters, LONGEST_LETTER } = require("../syllable-align");

/** The recording as 16 kHz mono PCM, decoded the way guide-voice.js decodes it. */
function pcm(file) {
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], { maxBuffer: 1e8 });
  const samples = new Int16Array(Math.floor(run.stdout.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = run.stdout.readInt16LE(i * 2);
  return samples;
}

const { cutSyllables } = require("../guide-voice");
const dir = process.argv[2];
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const timings = JSON.parse(readFileSync(join(dir, "timings.json"), "utf8"));
const safeName = text => text.normalize("NFC").replace(/\u0301/gu, "").replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 40);
const VOWELS = "аеёиоуыэюя";

const words = [];
for (const entry of manifest.filter(item => item.kind === "syllables" && item.language === "ru" && !item.error)) {
  const parts = entry.syllables;
  const said = Object.keys(timings).find(text => letters(text).join("") === letters(parts.join("")).join(""));
  if (!said) continue;
  const alignment = timings[said];
  const spans = syllableSpans(parts, alignment);
  const segments = spans && syllableSegments(spans);
  if (!segments) { words.push({ word: parts.join(""), raw: `raw-${safeName(said)}.mp3`, error: "no cut" }); continue; }
  const stressed = parts.findIndex(part => /\u0301/u.test(part));
  const raw = `raw-${safeName(said)}.mp3`;
  const nuclei = vowelNuclei(pcm(join(dir, raw)), 16000, spans.map(span => ({ start: span.start, end: Math.min(span.end, span.lastStart + LONGEST_LETTER) })));
  const shaping = syllableShaping(nuclei, { stressed });
  // Where each syllable's vowel letter starts and ends in the raw recording.
  const chars = [];
  alignment.characters.forEach((char, i) => {
    for (const letter of letters(char)) chars.push({ letter, start: alignment.character_start_times_seconds[i], end: alignment.character_end_times_seconds[i] });
  });
  let at = 0;
  const syllables = parts.map((part, i) => {
    const own = chars.slice(at, at += letters(part).length);
    const vowel = own.find(({ letter }) => VOWELS.includes(letter));
    return { text: part, stressed: i === stressed, cut: segments[i], vowel: vowel && { letter: vowel.letter, start: vowel.start, end: vowel.end,
      before: own[own.indexOf(vowel) - 1]?.letter ?? "" }, nucleus: nuclei[i]?.seconds ?? null, window: nuclei[i] && { start: nuclei[i].start, end: nuclei[i].end }, tempoV3: 1, tempoV4: shaping[i].tempo, gainV4: shaping[i].gain };
  });
  words.push({ word: parts.join("").replace(/\u0301/gu, ""), raw, syllables });
}

(async () => {
  mkdirSync(join(dir, "cuts"), { recursive: true });
  for (const word of words.filter(item => item.syllables)) {
    const audio = readFileSync(join(dir, word.raw));
    const v3 = word.syllables.map(s => s.cut);
    const v4 = word.syllables.map(s => ({ ...s.cut, tempo: s.tempoV4, gain: s.gainV4, vowel: s.window }));
    writeFileSync(join(dir, "cuts", `${word.word}-v3.mp3`), await cutSyllables(audio, v3));
    writeFileSync(join(dir, "cuts", `${word.word}-v4.mp3`), await cutSyllables(audio, v4));
  }
  process.stdout.write(JSON.stringify(words, null, 1) + "\n");
})();
