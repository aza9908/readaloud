import { spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

/**
 * 250 ms of quiet after the line, with a 30 ms fade over its last sound. eleven_v3 (Kazakh, English)
 * ends the audio on the last letter; without the pad the end of the word was lost when a sound or
 * the microphone followed (speech/test/guideClips.test.js checks every clip).
 */
function padTail(mp3) {
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-i", "pipe:0",
    "-af", "areverse,afade=t=in:st=0:d=0.03,areverse,apad=pad_dur=0.25", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-ac", "1", "-f", "mp3", "pipe:1"],
  { input: mp3, maxBuffer: 1e8 });
  if (run.status !== 0 || run.stdout.length < 1000) throw new Error("ffmpeg is needed to pad the clip's tail");
  return run.stdout;
}

// Shyraq has one voice in every language, the same one the speech service uses at run time.
const { SAY_AS, SHYRAQ_VOICES, elevenRequest } = createRequire(import.meta.url)("../speech/guide-voice.js");

// Render only Bookser's published guide script. This tool never runs in the app or speech service.
const lines = JSON.parse(await readFile(new URL("../src/lib/guideLines.json", import.meta.url), "utf8"));
const args = process.argv.slice(2);
const selected = [...new Set(args.filter(arg => arg !== "--all"))];
const languages = selected.length ? selected : ["ru"];
const apiKey = process.env.ELEVENLABS_API_KEY;
const voices = languages.map(language => process.env["ELEVENLABS_GUIDE_VOICE_" + language.toUpperCase()] || SHYRAQ_VOICES[language]?.voice);
if (!apiKey || languages.some((language, index) => !Object.hasOwn(lines, language) || !/^[A-Za-z0-9_-]{10,48}$/u.test(voices[index] ?? ""))) {
  throw new Error("Set ELEVENLABS_API_KEY and ELEVENLABS_GUIDE_VOICE_RU, _KK or _EN for the selected languages.");
}

const updates = [];
for (const [index, language] of languages.entries()) {
  const keys = args.includes("--all") ? Object.keys(lines[language]) : ["intro"];
  for (const line of keys) {
    const response = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + voices[index] +
      "/with-timestamps?output_format=mp3_44100_128", {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        // Respell names (Шырақ, Буксер) so they are said the way we say them; word count stays the same.
        ...elevenRequest(language, SAY_AS[language].reduce((text, [pattern, spoken]) => text.replace(pattern, spoken), lines[language][line]), false),
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`ElevenLabs returned ${response.status} for ${language}-${line}`);
    const { audio_base64: mp3, normalized_alignment, alignment } = await response.json();
    const timing = normalized_alignment ?? alignment;
    const characters = timing?.characters;
    const starts = timing?.character_start_times_seconds;
    const ends = timing?.character_end_times_seconds;
    if (typeof mp3 !== "string" || mp3.length < 1000 || !characters?.length ||
        characters.length !== starts?.length || characters.length !== ends?.length) {
      throw new Error(`Missing audio or character timings for ${language}-${line}`);
    }
    const glyphs = characters.map((letter, i) => [letter, starts[i], ends[i]]);
    if (glyphs.some(([letter, start, end], i) => typeof letter !== "string" ||
      !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || (i > 0 && end < glyphs[i - 1][2]))) {
      throw new Error(`Invalid character timings for ${language}-${line}`);
    }
    const path = "../src/assets/guide/" + language + "-" + line;
    updates.push([new URL(path + ".mp3", import.meta.url), padTail(Buffer.from(mp3, "base64"))]);
    updates.push([new URL(path + ".timing.json", import.meta.url), JSON.stringify(glyphs) + "\n"]);
    console.log("Rendered " + language + "-" + line + " (" + glyphs.length + " characters).");
  }
}

for (const [file, payload] of updates) {
  const pending = new URL(file.href + ".next");
  await writeFile(pending, payload);
  await rename(pending, file);
}
