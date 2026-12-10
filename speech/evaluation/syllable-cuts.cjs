// For every word rendered by syllables in a voice-samples run (VOICE_SAMPLES=syllables), where each
// syllable and its vowel sit in the raw with-timestamps recording, and the tempo each piece gets
// with the aligned-v3 cut (the common tempo) and the aligned-v4 cut (syllableTempos).
//
//   node speech/evaluation/syllable-cuts.cjs SAMPLES_DIR > cuts.json
//
// syllable-vowels.py measures the vowels from this file and the raw recordings.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { syllableSpans, syllableVowels, syllableTempos, syllableSegments, letters } = require("../syllable-align");

const dir = process.argv[2];
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const timings = JSON.parse(readFileSync(join(dir, "timings.json"), "utf8"));
const safeName = text => text.normalize("NFC").replace(/́/gu, "").replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 40);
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
  const stressed = parts.findIndex(part => /́/u.test(part));
  const vowels = syllableVowels(parts, alignment);
  const tempos = syllableTempos(vowels, { stressed });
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
      before: own[own.indexOf(vowel) - 1]?.letter ?? "" }, tempoV3: 1, tempoV4: tempos[i] };
  });
  words.push({ word: parts.join("").replace(/́/gu, ""), raw: `raw-${safeName(said)}.mp3`, syllables });
}
process.stdout.write(JSON.stringify(words, null, 1) + "\n");
