// CI baseline: comment-only change (do not merge).
const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { syllableSpans, vowelNuclei, practiceShaping, syllableSegments, russianSyllableCuts, cutFilter, TRIM_START, TRIM_END, NASAL_END, PAD_END, LONGEST_LETTER } = require("./syllable-align");
const { voiceLanguage, spellNumbers } = require("./spoken-text");
const { AZHAR, kazakhTake } = require("./kk-practice");
const { kazakhWordEnd } = require("./kk-word-end");
const { kazakhVerbVowel, kazakhStressVowel } = require("./kk-stress.mjs");

const releaseVoices = path.join(__dirname, "guide-voices");
const voices = process.env.BOOKSER_GUIDE_VOICES ||
  (existsSync(releaseVoices) ? releaseVoices : "/opt/bookser-speech/guide-voices");

/**
 * How Shyraq sounds. He is a small, bright flame: brisk, ringing and sure of himself, not a
 * slow narrator. Normal speech runs at natural tempo with lively intonation (noise_scale) and
 * rhythm (noise_w) and a slightly raised pitch; "slow" is for teaching a word and stays slow
 * and clear, without the pitch lift.
 */
function voiceStyle(language, slow, mood) {
  if (slow) return { speed: language === "ru" ? "1.25" : language === "kk" ? "1.15" : "1.16", pause: "0.24", noise: "0.5", rhythm: "0.6", pitch: 1 };
  // Female voices, clear and unhurried: lower noise keeps every syllable distinct.
  if (language === "ru") return { speed: "0.98", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1.03 };
  if (language === "kk") {
    // The same F3 speaker. Match the energy of the line if the primary service is offline.
    if (mood === "excited" || mood === "cheerful") return { speed: "0.96", pause: "0.16", noise: "0.64", rhythm: "0.82", pitch: 1.045 };
    if (mood === "curious") return { speed: "1.01", pause: "0.21", noise: "0.62", rhythm: "0.8", pitch: 1.04 };
    if (mood === "calm" || mood === "gentle") return { speed: "1.04", pause: "0.22", noise: "0.55", rhythm: "0.72", pitch: 1 };
    return { speed: "1.0", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1.03 };
  }
  return { speed: "0.97", pause: "0.15", noise: "0.667", rhythm: "0.8", pitch: 1.04 };
}

// The Russian voice has no Kazakh letters ("Шырақ" would be read with a gap), so fold them
// to their Russian sounds for Russian playback only.
const KAZAKH_TO_RUSSIAN = { ә: "а", ғ: "г", қ: "к", ң: "н", ө: "о", ұ: "у", ү: "у", һ: "х", і: "и" };
// A bare letter is read as /ŋə/ by the fallback. Model the sound at the end of
// «ың» (https://qarlygash.qr-pib.kz/ru/p/2207). Never respell it inside a word.
const kazakhLetter = text => text.replace(/(?<![\p{L}\p{M}\p{N}-])ң(?![\p{L}\p{M}\p{N}-])/giu, "ың");

function speakable(language, text) {
  // The stress mark (U+0301) is for ElevenLabs; Piper would read it as a pause or drop the letter.
  const clean = spellNumbers(language, text.replace(/\u0301/gu, "").replace(/\s+/gu, " ").trim());
  if (language === "kk") return kazakhLetter(clean);
  if (language !== "ru") return clean;
  return clean.replace(/[әғқңөұүһі]/giu, (letter) => {
    const plain = KAZAKH_TO_RUSSIAN[letter.toLowerCase()];
    return letter === letter.toLowerCase() ? plain : plain.toUpperCase();
  });
}

/**
 * Shyraq's one voice. With ELEVENLABS_API_KEY set, every line is spoken by the same ElevenLabs
 * voice as the recorded clips, so book pages and tricky words sound exactly like the intro.
 * Each distinct text is synthesised once and kept on disk; Piper is the fallback.
 */
// A native female speaker per language: an English voice reading Russian or Kazakh carried an
// English accent and wrong stress. Russian uses Multilingual v2, which places Russian stress best.
// Measured 10 Dec 2026 (speech/evaluation/README.md): eleven_v3 with language_code "ru" and a stress
// mark on every word did no better, and marking every word on v2 added a mispronunciation. Measure
// with speech/evaluation/tts-roundtrip.mjs before changing the Russian model, voice or marks.
const EKATERINA = "GN4wbsbejSnGSa1AzjH5";
const SHYRAQ_VOICES = {
  ru: { voice: process.env.BOOKSER_ELEVEN_VOICE_RU || EKATERINA, model: "eleven_multilingual_v2" }, // Ekaterina
  kk: { voice: process.env.BOOKSER_ELEVEN_VOICE_KK || AZHAR, model: "eleven_v3" },                                // Azhar
  en: { voice: process.env.BOOKSER_ELEVEN_VOICE_EN || "Gvt0qzlFKLLx6pLJkZoi", model: "eleven_v3" },              // Vexa
};
const voiceCache = process.env.BOOKSER_VOICE_CACHE || "/var/lib/bookser-speech/voice-cache";
// Respellings so the voice says names the way we say them.
// «Бу́ксер»: stress on the first syllable and a soft «е» (a plain «Буксер» came out as «Буксиор»,
// «Буксэр» sounded hard).
const SAY_AS = { ru: [[/(?:Bookser|Буксер)/gu, "Бу\u0301ксер"], [/Шырақ/gu, "Шырак"],
  [/(?<!\p{L})те́?мно(?=-си́?н)/giu, part => part.replace(/е́?/iu, "ё")]], kk: [[/Bookser/gu, "Буксер"]], en: [[/Shyraq/gu, "Shuh-rahk"], [/Bookser/gu, "Book-ser"]] };

/**
 * Teaching speed. Pilot testers found warm-up words too fast. Where the model takes a speed
 * (Multilingual v2, Russian) it is asked for SLOW_SPEED; eleven_v3 (Kazakh, English) has no speed
 * setting, so its normal audio is slowed here with ffmpeg's atempo, which keeps the pitch.
 */
const SLOW_SPEED = 0.75;
const SLOW_TEMPO = 0.8;
// Reviewed, complete Ekaterina replays. Match the exact spelling, stress
// and syllable plan. A different split or voice uses normal alignment.
const russianReplays = new Map([
  ["мед·ве́дь", "bear.mp3"],
  ["ли·си́ч·ка-·сес·три́ч·ка", "fox.mp3"],
  ["те́с·на·я-·пре·те́с·на·я", "tight.mp3"],
  ["жи́·ли-·бы́·ли", "live.mp3"],
]);
const replayDir = existsSync(path.join(__dirname, "ru-practice"))
  ? path.join(__dirname, "ru-practice") : path.join(__dirname, "../server/deploy/ru-practice");

/** Quiet between syllables when a word is said syllable by syllable. */
const SYLLABLE_GAP = 0.3;
/**
 * Version of syllable audio. v1 joined one request per syllable (every syllable got its own
 * stress: the accent pilot testers heard); v2 cuts one slow recording of the whole word; v3 keeps the
 * last letter up to 0.8 s and ends with 250 ms of quiet (v2 clipped the last letter at 0.45 s); v4 slows
 * a syllable whose vowel sounds shorter than 120 ms and keeps the stressed syllable the longest and
 * loudest (vowelNuclei, syllableShaping: «при» of «прибежала» was a 40 ms slice heard as «пры»).
 * Russian and Kazakh word practice have additional cache versions below.
 */
const SYLLABLE_VERSION = "aligned-v4";
const speedSupported = model => model !== "eleven_v3";

/**
 * How Shyraq feels in a line. The chat model picks one per answer (shyraqChat.mjs) and scripted
 * lines carry their own. Taught words keep their stable reading preset.
 */
const MOODS = ["cheerful", "curious", "gentle", "excited", "calm", "proud"];

/**
 * Multilingual v2 (Russian): lower stability and more style give a livelier line; gentle and calm
 * stay steadier and a touch slower. Ranges as the ElevenLabs docs give them (stability, style
 * 0..1, speed 0.7..1.2).
 */
const V2_MOODS = {
  cheerful: { stability: 0.4, style: 0.4, speed: 1.0 },
  curious: { stability: 0.45, style: 0.3, speed: 0.97 },
  gentle: { stability: 0.55, style: 0.2, speed: 0.95 },
  excited: { stability: 0.35, style: 0.45, speed: 1.0 },
  calm: { stability: 0.55, style: 0.2, speed: 0.95 },
  proud: { stability: 0.4, style: 0.4, speed: 0.98 },
};
/**
 * eleven_v3 (Kazakh, English) is directed with audio tags before phrases. Stability is
 * one of three presets there (0 Creative, 0.5 Natural, 1 Robust); Natural follows the tags
 * without the Creative preset's hallucinations.
 */
const V3_TAGS = { cheerful: "[cheerfully]", curious: "[curious]", gentle: "[warmly]", excited: "[excited]", calm: "[softly]", proud: "[cheerfully]" };
const V3_STABILITY = 0.5;

const knownMood = mood => MOODS.includes(mood) ? mood : undefined;

// Only isolated practice words. Keep page narration and expressive chat unchanged.
const russianWord = (language, text, mood) => language === "ru" && !knownMood(mood) &&
  /^[а-яё\u0301]+(?:[-‐‑][а-яё\u0301]+)*$/iu.test(text);

const kazakhWord = (language, text, mood) => language === "kk" && !knownMood(mood) &&
  /^[а-яёәғқңөұүһі]+(?:[-‐‑][а-яёәғқңөұүһі]+)*$/iu.test(text);

function markedKazakhWord(text) {
  const vowel = kazakhStressVowel(text);
  return vowel === undefined ? text : text.slice(0, vowel + 1) + "\u0301" + text.slice(vowel + 1);
}

// A single chat turn may span a greeting, an explanation and a question. Keep
// the direction in the voice request so it never appears in the child's book.
function kazakhTone(sentence, mood) {
  if (mood === "calm") return mood;
  if (/\?[!?.…»”"')]*$/u.test(sentence)) return "curious";
  if (/![!.…»”"')]*$/u.test(sentence)) {
    if (mood === "proud") return "excited";
    // An exclamation in a story can be a warning. Infer joy only for clear praise or greetings.
    if (!mood && /^(?:Сәлем|Жара́?йсың|Тамаша|Керемет|Мәссаған)(?!\p{L})/iu.test(sentence)) return "cheerful";
  }
  return mood;
}

function kazakhLine(text, mood) {
  const cadence = knownMood(mood);
  // A conversational question can contain a verb without ң (e.g. «Ол не дейді?»).
  // Share reviewed personal endings and lexical exceptions with the cards.
  const dialogue = cadence && /\s/u.test(text);
  const words = kazakhLetter(text).replace(/[\p{L}\p{M}]+/gu, word =>
    dialogue || /ң/iu.test(word) || kazakhVerbVowel(word) === undefined ? markedKazakhWord(word) : word);
  if (mood && !cadence) return { text: words };
  let previous, changes = 0;
  const line = words.split(/(?<=[.!?…])(\s+)/u).map(sentence => {
    if (!sentence.trim()) return sentence;
    const tone = kazakhTone(sentence, cadence) ?? (previous ? "gentle" : undefined);
    const tag = V3_TAGS[tone];
    if (!tag || previous === tag || changes >= 3) return sentence;
    previous = tag;
    changes++;
    return tag + " " + sentence;
  }).join("");
  return changes ? { text: line, voice_settings: { stability: V3_STABILITY } } : { text: line };
}

/** Voice settings and the audio tag for a mood on a model. */
function moodVoice(model, mood) {
  if (!knownMood(mood)) return { tag: "", settings: undefined };
  if (model === "eleven_v3") return { tag: V3_TAGS[mood], settings: { stability: V3_STABILITY } };
  const { stability, style, speed } = V2_MOODS[mood];
  return { tag: "", settings: { stability, similarity_boost: 0.8, style, use_speaker_boost: true, speed } };
}

/**
 * mode: false/"normal", true/"slow", or "syllables". The speed is part of the key, so changing it
 * never serves audio made at the old speed; so is the mood (a curious line is not a calm one).
 */
function cacheKey(language, text, mode, mood) {
  const { voice, model } = SHYRAQ_VOICES[language];
  const kind = mode === true || mode === "slow" ? (speedSupported(model) ? `slow-${SLOW_SPEED}` : `slow-atempo-${SLOW_TEMPO}`)
    : mode === "syllables" ? `syllables-${SYLLABLE_VERSION}-${SYLLABLE_GAP}-${speedSupported(model) ? SLOW_SPEED : SLOW_TEMPO}` : "normal";
  const parts = [voice, model, language, kind, text];
  if (language === "ru" && (mode === "syllables" || russianWord(language, sayAs(language, text), kind === "normal" ? mood : undefined))) {
    parts.push("ru-practice-v1");
    if (mode === "syllables") parts.push("ru-acoustic-cuts-v1");
  }
  if (language === "kk") {
    const spoken = sayAs(language, text);
    const take = !knownMood(mood) && kazakhTake(voice, text, mode === "syllables");
    const word = mode === "syllables" ? text.replaceAll("·", "") : spoken;
    // Invalidate only the newly directed practice forms. Other words
    // and saved conversations keep the family's original Azhar audio.
    if (!knownMood(mood) && kazakhVerbVowel(word) === undefined && kazakhStressVowel(word) !== undefined) {
      parts.push("kk-stress-v2", markedKazakhWord(word));
    }
    if (take?.pronunciationFix) {
      parts.push("kk-reviewed-v1", take.version);
      if (mode === true || mode === "slow") parts.push(String(take.practiceTempo ?? SLOW_TEMPO));
    }
    if (mode === "syllables" || kazakhWord(language, spoken, kind === "normal" ? mood : undefined)) parts.push("kk-practice-v1");
    if ((mode === true || mode === "slow") && kazakhWord(language, spoken)) parts.push("kk-word-end-v1");
    if (/ң/iu.test(spoken) || (mode !== "syllables" && /[!?]/u.test(text))) parts.push("kk-nasal-prosody-v1");
  }
  if (knownMood(mood) && kind === "normal") parts.push("mood:" + mood);
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

/**
 * A line always ends with closing punctuation when it goes to the voice. Without it the model ends
 * the audio on the last sound as if more were coming (eleven_v3 most of all: its Kazakh and English
 * clips stopped right on the last letter, en-introHelp mid-sound). A line of several words that ends
 * in a letter (a page sentence cut at a comma, a chat reply) gets a full stop; the cache key keeps
 * the text as written.
 */
function closed(text) {
  const line = String(text ?? "").replace(/\s+$/u, "");
  return /[.!?…»"”')\]]$/u.test(line) ? line : line + ".";
}

/**
 * Request body for ElevenLabs. eleven_v3 is told the language (language_code); Multilingual v2 is
 * not: the API reference says it does not take language_code (it is ignored), and it reads Russian
 * from the text. A slow line asks v2 for SLOW_SPEED; a mood adds settings (v2) or a tag (v3).
 */
function elevenRequest(language, text, slow, mood) {
  const { model } = SHYRAQ_VOICES[language];
  // The word already has its native spelling and any number has been expanded.
  // Protect ң in both normal and timestamped requests. Keep the provider's
  // normalizer for dates, other unresolved numbers and mixed-script phrases.
  const native = language === "kk" && /ң/iu.test(text) && !/[\p{N}\p{Script=Latin}]/u.test(text)
    ? { apply_text_normalization: "off" } : {};
  // The same Azhar voice for taps, slow replay and timed syllables. Keep both
  // Kazakh і in «жібереді», give the model a complete utterance and use its
  // stable reading preset. v3 does not take v2's previous_text.
  if (kazakhWord(language, text, slow ? undefined : mood)) {
    return { text: closed(markedKazakhWord(kazakhLetter(text))), model_id: model, language_code: language, voice_settings: { stability: 1 }, ...native };
  }
  // Multilingual v2 has very little language context in a single word. previous_text
  // is context only. Close the utterance so the model has room to finish its last sound.
  const practice = russianWord(language, text, slow ? undefined : mood);
  const said = practice || (!slow && /\s/u.test(text.trim())) ? closed(text) : text;
  if (language === "kk" && !slow) {
    return { ...kazakhLine(said, mood), model_id: model, language_code: language, ...native };
  }
  const { tag, settings } = slow ? { tag: "", settings: undefined } : moodVoice(model, mood);
  const voice_settings = slow && speedSupported(model) ? { speed: SLOW_SPEED } : settings;
  return {
    text: tag ? `${tag} ${said}` : said, model_id: model,
    ...(practice ? { previous_text: "Послушай внимательно." } : {}),
    ...(model === "eleven_v3" ? { language_code: language } : {}),
    ...(voice_settings ? { voice_settings } : {}),
  };
}

/** Voice cache counters for the speech server's /metrics (a hit costs nothing, a miss costs ElevenLabs characters). */
const voiceStats = { hits: 0, misses: 0, piper: 0 };

/** Where a whole line said by ElevenLabs is cached, the same path elevenVoice reads and writes. */
function voiceCacheFile(language, text, slow, mood) {
  const clean = String(text ?? "").replace(/\s+/gu, " ").trim();
  return path.join(voiceCache, language, cacheKey(language, clean, slow, mood) + ".mp3");
}

// Cache keys include the voice, model, stress marks, language and delivery.
// Losing the provider key must not make the original recordings disappear.
function recorded(file) {
  try {
    const audio = readFileSync(file);
    if (audio.length) {
      voiceStats.hits++;
      return audio;
    }
  } catch { /* No recording yet. */ }
}

function remember(file, audio) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file + ".part", audio);
    renameSync(file + ".part", file);
  } catch { /* Cache is a saving, not a requirement. */ }
}

/** Run ffmpeg with `input` on stdin (or none), resolve with its mp3 output. */
function ffmpeg(args, input, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-nostdin", "-hide_banner", "-v", "error", "-threads", "1", ...args],
      { stdio: [input ? "pipe" : "ignore", "pipe", "ignore"] });
    const chunks = [];
    let bytes = 0, settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", fail);
      child.kill("SIGKILL");
      reject(new Error("Guide audio unavailable"));
    };
    const timer = setTimeout(fail, 15000);
    signal?.addEventListener("abort", fail, { once: true });
    child.once("error", fail);
    child.stdout.on("data", buffer => { bytes += buffer.length; if (bytes > 3000000) fail(); else chunks.push(buffer); });
    child.once("close", code => {
      if (settled) return;
      if (code !== 0 || bytes < 120) { fail(); return; }
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", fail);
      resolve(Buffer.concat(chunks));
    });
    if (input) { child.stdin.on("error", fail); child.stdin.end(input); }
  });
}

const MP3_OUT = ["-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"];

/**
 * The same audio slower, pitch kept (eleven_v3 has no speed setting), with the quiet around it
 * trimmed to 50 ms: v3 sometimes adds up to two seconds of silence after a single word, and the
 * microphone would wait through it. Then 250 ms of quiet (PAD_END) so the last letter is never lost.
 */
function slowDown(audio, signal, tempo = SLOW_TEMPO, nasalEnd = false) {
  return ffmpeg(["-i", "pipe:0", "-af", `${TRIM_START},${nasalEnd ? NASAL_END : TRIM_END},atempo=${tempo},${PAD_END}`, ...MP3_OUT], audio, signal);
}

/** One recording of a word cut at `segments`, each piece slowed by its own tempo or `tempo`, SYLLABLE_GAP between them. */
function cutSyllables(audio, segments, signal, gap = SYLLABLE_GAP, tempo = 1) {
  return ffmpeg(["-i", "pipe:0", "-filter_complex", cutFilter(segments, gap, tempo), "-map", "[out]", ...MP3_OUT], audio, signal);
}

async function practiceSamples(audio, signal) {
  try {
    const pcm = await ffmpeg(["-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], audio, signal);
    const samples = new Int16Array(Math.floor(pcm.length / 2));
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
    return samples;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

async function slowKazakhWord(audio, word, signal) {
  const samples = await practiceSamples(audio, signal);
  const end = samples && kazakhWordEnd(samples, word);
  if (!end) return slowDown(audio, signal, SLOW_TEMPO, /ң$/iu.test(word));
  // All times refer to the original recording. Fade before trimming the
  // leading silence, and give atempo quiet samples to finish the last sound.
  const fade = end >= samples.length / 16000 ? 0.01 : 0.03;
  const filter = [`atrim=end=${end}`, `afade=t=out:st=${end - fade}:d=${fade}`, TRIM_START,
    "apad=pad_dur=0.04", `atempo=${SLOW_TEMPO}`, PAD_END].join(",");
  return ffmpeg(["-i", "pipe:0", "-af", filter, ...MP3_OUT], audio, signal);
}

/** The text as the voice should hear it: names respelled, numbers written out. */
function sayAs(language, text) {
  return spellNumbers(language, SAY_AS[language].reduce((line, [pattern, spoken]) => line.replace(pattern, spoken), text));
}

function practiceForms(language, text, mood) {
  if (!russianWord(language, text, mood) && !kazakhWord(language, text, mood)) return [];
  const lower = text.toLowerCase();
  const title = lower[0].toUpperCase() + lower.slice(1);
  if (lower === title || (text !== lower && text !== title)) return [];
  return [text === lower ? title : lower];
}

async function elevenVoice(language, text, slow, signal, reserve, mood) {
  const key = process.env.ELEVENLABS_API_KEY;
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || clean.length > 1200) return undefined;
  // A tap, the warm-up and the slow replay all use the same two stresses.
  // Check before the old synthesis cache. Never replace a sentence or an expressive line.
  if (language === "ru" && SHYRAQ_VOICES.ru.voice === EKATERINA && !knownMood(mood) &&
      /^лиси́?чка[-‐‑]сестри́?чка$/iu.test(clean)) {
    const replay = recorded(path.join(replayDir, slow ? "fox-slow.mp3" : "fox-word.mp3"));
    if (replay) return replay;
  }
  const take = language === "kk" && !knownMood(mood) && kazakhTake(SHYRAQ_VOICES.kk.voice, clean);
  const file = voiceCacheFile(language, clean, slow, mood);
  const cached = recorded(file);
  if (cached) return cached;
  // The original words can be stored under their book's initial capital.
  // Never fold accents, distinct Kazakh letters or the case of a sentence.
  const wordForms = practiceForms(language, clean, mood);
  for (const form of wordForms) {
    const original = recorded(voiceCacheFile(language, form, slow));
    if (original) return original;
  }
  if (take && (take.pronunciationFix || !slow)) {
    // Already trimmed and faded. Running the exhalation detector again could
    // remove a quiet final vowel or ң. Leave atempo enough trailing samples.
    const audio = slow ? await ffmpeg(["-i", "pipe:0", "-af",
      `apad=pad_dur=0.04,atempo=${take.practiceTempo ?? SLOW_TEMPO},${PAD_END}`, ...MP3_OUT], take.audio, signal) : take.audio;
    // An offline copy must never occupy the original recording's key.
    if (take.pronunciationFix) remember(file, audio);
    voiceStats.hits++;
    return audio;
  }
  if (slow && !speedSupported(SHYRAQ_VOICES[language].model)) {
    // eleven_v3: the normal line (itself cached and shared with normal speech), slowed here.
    const normal = await elevenVoice(language, clean, false, signal, reserve, undefined);
    if (!normal) return undefined;
    const word = sayAs(language, clean);
    const slowed = kazakhWord(language, word)
      ? await slowKazakhWord(normal, word, signal)
      : await slowDown(normal, signal, SLOW_TEMPO, language === "kk" && /ң$/iu.test(clean));
    if (!take || existsSync(voiceCacheFile(language, clean, false))) remember(file, slowed);
    return slowed;
  }
  if (!key) return undefined;
  // A cache miss costs ElevenLabs characters. The caller's ledger decides whether this family may
  // still spend them this month; when it refuses, the line is spoken by Piper instead.
  const spoken = sayAs(language, clean);
  const body = elevenRequest(language, spoken, slow, mood);
  if (reserve && !reserve((body.previous_text || language === "kk") ? body.text.length : clean.length)) return undefined;
  voiceStats.misses++;
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${SHYRAQ_VOICES[language].voice}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify(body),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error("ElevenLabs " + response.status);
  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length < 400 || audio.length > 1500000) throw new Error("ElevenLabs audio size");
  remember(file, audio);
  return audio;
}

/**
 * The slow word with a start and end time for every character it spoke (ElevenLabs
 * with-timestamps), or undefined without a key or when the family's budget refuses.
 * eleven_v3 has no speed setting: its audio comes at normal speed and the caller slows the pieces.
 */
async function elevenTimed(language, word, signal, reserve) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return undefined;
  const body = elevenRequest(language, sayAs(language, word), true);
  if (reserve && !reserve(body.previous_text || kazakhWord(language, word) ? body.text.length : word.length)) return undefined;
  voiceStats.misses++;
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${SHYRAQ_VOICES[language].voice}/with-timestamps?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error("ElevenLabs " + response.status);
  const data = await response.json();
  const audio = typeof data?.audio_base64 === "string" ? Buffer.from(data.audio_base64, "base64") : Buffer.alloc(0);
  if (audio.length < 400 || audio.length > 1500000) throw new Error("ElevenLabs audio size");
  return { audio, alignment: data.alignment ?? data.normalized_alignment };
}

// If live synthesis fails, a different delivery of the very same line in
// the original voice is preferable to a sudden change of speaker. Do not
// save this as the requested mood or speed, even in the browser.
async function originalDelivery(language, text, slow, signal, mood) {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || clean.length > 1200 || (language !== "kk" && language !== "ru")) return;
  if (!slow) {
    for (const tone of [undefined, ...MOODS]) {
      if (tone === knownMood(mood)) continue;
      const sameLine = recorded(voiceCacheFile(language, clean, false, tone));
      if (sameLine) return sameLine;
    }
  }
  if (!russianWord(language, clean) && !kazakhWord(language, clean)) return;
  for (const word of [clean, ...practiceForms(language, clean)]) {
    const otherSpeed = recorded(voiceCacheFile(language, word, !slow));
    if (!otherSpeed) continue;
    if (!slow) return otherSpeed;
    return language === "ru" ? slowDown(otherSpeed, signal, SLOW_SPEED) : slowKazakhWord(otherSpeed, word, signal);
  }
}

/** One line, and whether it is safe to remember as the requested recording. */
async function voiceWithSource(language, text, slow, signal, reserve, mood) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  // A Russian or Kazakh line never goes through the English voice.
  const voice = voiceLanguage(language, text);
  try {
    const audio = await elevenVoice(voice, text, slow, signal, reserve, mood);
    if (audio) return { audio, source: "eleven" };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Shyraq voice: live synthesis unavailable:", error.message);
  }
  signal?.throwIfAborted();
  const original = await originalDelivery(voice, text, slow, signal, mood);
  if (original) return { audio: original, source: "alternate" };
  voiceStats.piper++;
  return { audio: await piperVoice(voice, text, slow, signal, mood), source: "piper" };
}

async function synthesizeVoice(language, text, slow, signal, reserve, mood, onTemporary) {
  const { audio, source } = await voiceWithSource(language, text, slow, signal, reserve, mood);
  if (source !== "eleven") onTemporary?.();
  return audio;
}

/**
 * A word said syllable by syllable, without an accent: the WHOLE word is said once, slowly, with
 * its stress (the Russian syllables carry U+0301 on the stressed one), and cut at the syllable
 * boundaries that the character timings give, with SYLLABLE_GAP of quiet between the pieces.
 * Each syllable keeps the pitch and stress it has inside the word. When the timings do not match
 * the syllables, or there are none (Piper), the whole slow word is played without a split rather
 * than syllables synthesised one by one. Kept on disk under SYLLABLE_VERSION.
 */
async function synthesizeSyllables(language, syllables, signal, reserve, onTemporary) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  const parts = syllables.map(part => String(part).replace(/\s+/gu, "").trim()).filter(Boolean);
  if (!parts.length || parts.length > 12) throw new Error("Invalid syllables");
  const word = parts.join("");
  const split = parts.join("·");
  if (language === "ru" && SHYRAQ_VOICES.ru.voice === EKATERINA) {
    const replay = russianReplays.get(split.toLowerCase());
    const audio = replay && recorded(path.join(replayDir, replay));
    if (audio) return audio;
  }
  const take = language === "kk" && kazakhTake(SHYRAQ_VOICES.kk.voice, split, true);
  const file = path.join(voiceCache, language, cacheKey(language, split, "syllables") + ".mp3");
  const cached = recorded(file);
  if (cached) return cached;
  const { model } = SHYRAQ_VOICES[language];
  try {
    if (take) {
      // Use the reviewed boundaries, not timings from a fresh rendition.
      // Give short syllables time to sound without stretching a whole word.
      const segments = take.segments.map(({ start, end }) => ({
        start, end, tempo: Math.min(SLOW_TEMPO, Math.max(0.55, (end - start) / 0.24)),
        padBeforeTempo: true,
      }));
      if (/ң$/iu.test(word)) segments.at(-1).nasalEnd = true;
      const audio = await cutSyllables(take.audio, segments, signal, SYLLABLE_GAP, SLOW_TEMPO);
      if (take.pronunciationFix) remember(file, audio);
      voiceStats.hits++;
      return audio;
    }
    const timed = await elevenTimed(language, word, signal, reserve);
    if (timed) {
      const tempo = speedSupported(model) ? 1 : SLOW_TEMPO;
      const nasalEnd = language === "kk" && /ң$/iu.test(word);
      const spans = parts.length > 1 ? syllableSpans(parts, timed.alignment) : null;
      const initial = spans && syllableSegments(spans);
      // A syllable with a very short (reduced) vowel is slowed, so it is not heard as another vowel.
      // and the stressed syllable stays the longest and loudest (syllableShaping).
      const letters = spans && spans.map(span => ({ start: span.start, end: Number.isFinite(span.lastStart) ? Math.min(span.end, span.lastStart + LONGEST_LETTER) : span.end }));
      const samples = initial && await practiceSamples(timed.audio, signal);
      const nuclei = samples && vowelNuclei(samples, 16000, letters);
      const cuts = language === "ru" ? russianSyllableCuts(initial, nuclei, samples, 16000) : initial;
      const shaping = cuts && practiceShaping(language, parts, nuclei, tempo);
      // Only the vowel itself is slowed; the consonants around it keep their pace.
      const segments = cuts && cuts.map((segment, i) => ({ ...segment, ...(shaping?.[i] ?? { tempo }), vowel: nuclei?.[i] ?? undefined }));
      if (segments && nasalEnd) segments.at(-1).nasalEnd = true;
      const audio = segments ? await cutSyllables(timed.audio, segments, signal, SYLLABLE_GAP, tempo)
        : tempo !== 1 ? await slowDown(timed.audio, signal, tempo, nasalEnd) : timed.audio;
      remember(file, audio);
      // The same recording is the word said slowly (v2) or normally (v3): keep it for those too.
      const plain = path.join(voiceCache, language, cacheKey(language, word, speedSupported(model)) + ".mp3");
      // A nonstandard split must not seed the whole-word cache with a different rendition.
      const reviewed = language === "kk" && kazakhTake(SHYRAQ_VOICES.kk.voice, word);
      if (!reviewed && !existsSync(plain)) remember(plain, timed.audio);
      if (!segments) console.warn("Shyraq voice: syllable timings did not match, whole slow word instead");
      return audio;
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Shyraq voice: syllable timings unavailable, whole slow word instead:", error.message);
  }
  onTemporary?.();
  return synthesizeVoice(language, word, true, signal, reserve);
}

async function piperVoice(language, text, slow, signal, mood) {
  signal?.throwIfAborted();
  const model = path.join(voices, language, "voice.onnx");
  const config = JSON.parse(readFileSync(model + ".json", "utf8"));
  const rate = config.audio.sample_rate;
  if (![16000, 22050, 24000, 44100].includes(rate)) throw new Error("Unrecognized sample rate");
  const expressive = language === "ru" || language === "kk";
  // Kazakh: the female ISSAI speaker F3, the voice Shyraq has in every language.
  const speaker = language === "kk" ? config.speaker_id_map?.ISSAI_KazakhTTS2_F3 : undefined;
  const style = voiceStyle(language, slow, language === "kk" ? kazakhTone(text, mood) : mood);
  // Pitch up without changing tempo: resample faster, then stretch back. Keeps phonemes intact.
  const lift = style.pitch !== 1
    ? `asetrate=${Math.round(rate * style.pitch)},aresample=${rate},atempo=${(1 / style.pitch).toFixed(4)},` : "";
  const presence = expressive ? "equalizer=f=3000:width_type=o:width=1.2:g=3," +
    "highshelf=f=6500:g=2," +
    "acompressor=threshold=0.12:ratio=2.2:attack=8:release=80:makeup=1.8," : "";
  const filter = lift + "aresample=24000,highpass=f=80," + presence + "alimiter=limit=0.89:level=false:latency=true";
  const voice = spawn(process.env.BOOKSER_GUIDE_PIPER || path.join(voices, "piper", "piper"), [
    "--model", model, "--length_scale", style.speed, "--sentence_silence", style.pause,
    ...(Number.isInteger(speaker) ? ["--speaker", String(speaker)] : []),
    "--noise_scale", style.noise, "--noise_w", style.rhythm, "--output_raw",
  ], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, OMP_NUM_THREADS: "1" } });
  const encode = spawn(process.env.BOOKSER_FFMPEG || "ffmpeg", [
    "-nostdin", "-hide_banner", "-v", "error", "-threads", "1",
    "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0",
    "-af", filter,
    "-c:a", "libmp3lame", "-b:a", expressive ? "64k" : "48k", "-f", "mp3", "pipe:1",
  ], { stdio: ["pipe", "pipe", "ignore"] });
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, voiceCode, encodeCode, settled = false;
    const done = () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", unavailable);
    };
    const unavailable = () => {
      if (settled) return;
      settled = true;
      done();
      voice.kill("SIGKILL");
      encode.kill("SIGKILL");
      reject(new Error("Guide audio unavailable"));
    };
    const finish = () => {
      if (settled || voiceCode === undefined || encodeCode === undefined) return;
      if (voiceCode !== 0 || encodeCode !== 0 || bytes < 120) { unavailable(); return; }
      settled = true;
      done();
      resolve(Buffer.concat(chunks));
    };
    const timeout = setTimeout(unavailable, 16000);
    signal?.addEventListener("abort", unavailable, { once: true });
    voice.once("error", unavailable);
    encode.once("error", unavailable);
    voice.stdin.on("error", unavailable);
    encode.stdin.on("error", unavailable);
    voice.stdout.pipe(encode.stdin);
    voice.once("close", code => {
      voiceCode = code;
      if (code !== 0) unavailable();
      else finish();
    });
    encode.stdout.on("data", buffer => {
      bytes += buffer.length;
      if (bytes > 1500000) unavailable();
      else chunks.push(buffer);
    });
    encode.once("close", code => {
      encodeCode = code;
      if (code !== 0) unavailable();
      else finish();
    });
    const line = speakable(language, text);
    voice.stdin.end((kazakhWord(language, line, slow ? undefined : mood) ? closed(line) : line) + "\n");
  });
}

module.exports = { voiceStats, voiceCacheFile, voiceCacheDir: voiceCache, synthesizeVoice, synthesizeSyllables, voiceStyle, speakable, cacheKey, SAY_AS, SHYRAQ_VOICES, elevenRequest, closed,
  slowDown, cutSyllables, sayAs, moodVoice, MOODS, V3_TAGS, SLOW_SPEED, SLOW_TEMPO, SYLLABLE_GAP, SYLLABLE_VERSION };
