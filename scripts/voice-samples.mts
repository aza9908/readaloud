/**
 * Renders Shyraq voice samples with the real ElevenLabs API, for listening (voice-samples.yml).
 * Five Russian and five Kazakh practice words, each slow and by syllables (one slow recording of
 * the whole word cut at the syllable timings), and one reply per language in three moods.
 * Writes mp3 files, the character timings ElevenLabs returned, and manifest.json to the folder
 * given as the first argument. Needs ELEVENLABS_API_KEY; the key is never printed.
 *
 *   npx tsx scripts/voice-samples.mts out/voice-samples
 *
 * VOICE_SAMPLES=syllables renders only Russian words by syllables (unstressed «при», «ри», «ли»
 * and ы for reference) and keeps each raw with-timestamps recording (raw-*.mp3), so the cut can be
 * redone and measured offline (speech/evaluation/syllable-vowels.py).
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { practiceWord } from "../src/lib/wordPractice";
import type { Language } from "../src/lib/types";

const out = path.resolve(process.argv[2] ?? "out/voice-samples");
mkdirSync(out, { recursive: true });
if (!process.env.ELEVENLABS_API_KEY) throw new Error("Set ELEVENLABS_API_KEY.");
// A fresh cache, so every sample is rendered now and nothing old is served.
process.env.BOOKSER_VOICE_CACHE = mkdtempSync(path.join(tmpdir(), "voice-samples-"));
process.env.BOOKSER_GUIDE_PIPER = path.join(process.env.BOOKSER_VOICE_CACHE, "no-piper");
const voice = createRequire(import.meta.url)("../speech/guide-voice.js");

// Keep the character timings of every with-timestamps answer, to check the cuts by eye.
const timings: Record<string, unknown> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const response = await realFetch(input, init);
  const url = String(input);
  if (url.includes("/with-timestamps") && response.ok) {
    const data = await response.clone().json();
    const text = JSON.parse(String(init?.body)).text;
    timings[text] = data.alignment ?? data.normalized_alignment;
    if (syllablesOnly && typeof data.audio_base64 === "string") writeFileSync(path.join(out, `raw-${safeName(text)}.mp3`), Buffer.from(data.audio_base64, "base64"));
  }
  return response;
};

const syllablesOnly = process.env.VOICE_SAMPLES === "syllables";
const words: Record<"ru" | "kk", string[]> = syllablesOnly ? {
  ru: ["прибежала", "прибежал", "приплыла", "пришла", "принесла", "приходили", "прискакала", "пригрело", "пригожий", "привет",
    "приветливо", "старика", "старику", "лисичка", "жили", "старик", "говорила", "рыбка", "были", "машина", "черепаха"],
  kk: [],
} : {
  ru: ["машина", "черепаха", "карандаш", "яблоко", "снеговик"],
  kk: ["балапан", "қарлығаш", "көбелек", "домбыра", "велосипед"],
};
const replies: Record<"ru" | "kk", string> = {
  ru: "Барсик спит на батарее? Вот это кот! А что он любит больше всего?",
  kk: "Мырза атты мысығың бар екен! Ол не ойнағанды жақсы көреді?",
};
const moods = ["cheerful", "curious", "gentle"];

const manifest: { file: string; language: Language; kind: string; text: string; syllables?: string[]; mood?: string; error?: string }[] = [];
const safeName = (text: string) => text.normalize("NFC").replace(/[́]/gu, "").replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 40);

async function render(file: string, entry: Omit<(typeof manifest)[number], "file">, make: () => Promise<Buffer>) {
  try {
    writeFileSync(path.join(out, file), await make());
    manifest.push({ file, ...entry });
    console.log("rendered", file);
  } catch (error) {
    manifest.push({ file, ...entry, error: (error as Error).message });
    console.log("FAILED", file, (error as Error).message);
  }
}

for (const language of ["ru", "kk"] as const) {
  for (const [index, raw] of words[language].entries()) {
    const word = practiceWord(raw, language);
    const base = `${language}-${index + 1}-${safeName(raw)}`;
    if (!syllablesOnly) await render(`${base}-slow.mp3`, { language, kind: "slow", text: word.spoken }, () => voice.synthesizeVoice(language, word.spoken, true));
    await render(`${base}-syllables.mp3`, { language, kind: "syllables", text: word.syllableText, syllables: word.voiceSyllables },
      () => voice.synthesizeSyllables(language, word.voiceSyllables));
  }
  for (const mood of syllablesOnly ? [] : moods) {
    await render(`${language}-reply-${mood}.mp3`, { language, kind: "reply", text: replies[language], mood },
      () => voice.synthesizeVoice(language, replies[language], false, undefined, undefined, mood));
  }
}

writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(path.join(out, "timings.json"), JSON.stringify(timings, null, 2) + "\n");
const failed = manifest.filter(entry => entry.error);
console.log(`${manifest.length - failed.length} of ${manifest.length} samples rendered.`);
if (failed.length) process.exitCode = 1;
