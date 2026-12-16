const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, readdirSync, mkdirSync, writeFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");

// The cache directory is read when guide-voice.js loads.
const cache = mkdtempSync(path.join(tmpdir(), "bookser-voice-cache-"));
process.env.BOOKSER_VOICE_CACHE = cache;
process.env.BOOKSER_GUIDE_PIPER = path.join(cache, "no-piper");
const voice = require("../guide-voice");
test.after(() => rmSync(cache, { recursive: true, force: true }));

const hasFfmpeg = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-version"]).status === 0;

/** An mp3 of `seconds` of tone with `lead` seconds of silence before and after. */
function toneMp3(seconds, lead = 0.2, frequency = 300) {
  const silence = ["-f", "lavfi", "-i", `aevalsrc=0:d=${lead}`];
  const run = spawnSync("ffmpeg", ["-v", "error", ...silence, "-f", "lavfi", "-i", `sine=f=${frequency}:d=${seconds}`, ...silence,
    "-filter_complex", "[0][1][2]concat=n=3:v=0:a=1,aformat=channel_layouts=mono",
    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"], { maxBuffer: 1e7 });
  assert.equal(run.status, 0);
  return run.stdout;
}

/** Duration in seconds and voiced seconds (samples louder than -40 dB) of an mp3. */
function measure(mp3) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"], { input: mp3, maxBuffer: 1e8 });
  const samples = run.stdout.length / 2;
  let voiced = 0;
  for (let i = 0; i < samples; i++) if (Math.abs(run.stdout.readInt16LE(i * 2)) > 328) voiced++;
  return { seconds: samples / 8000, voiced: voiced / 8000 };
}

test("teaching speed: Multilingual v2 is asked for 0.75, eleven_v3 gets no speed setting", () => {
  assert.equal(voice.SLOW_SPEED, 0.75);
  assert.deepEqual(voice.elevenRequest("ru", "сло́во", true).voice_settings, { speed: 0.75 });
  assert.deepEqual(voice.elevenRequest("kk", "сөз", true).voice_settings, { stability: 1 });
  assert.equal(voice.elevenRequest("en", "word", true).voice_settings, undefined);
  assert.equal(voice.elevenRequest("ru", "слово", false).voice_settings, undefined);
});

test("slow, normal and syllable audio are cached under different keys", () => {
  const keys = new Set([voice.cacheKey("kk", "сөз", false), voice.cacheKey("kk", "сөз", true), voice.cacheKey("kk", "сөз", "syllables")]);
  assert.equal(keys.size, 3);
  assert.equal(voice.cacheKey("ru", "Привет", false), voice.cacheKey("ru", "Привет", "normal"));
});

test("only the Russian syllable key expires after acoustic boundary adjustment", () => {
  const { ru, en } = voice.SHYRAQ_VOICES;
  const ruKey = (kind, text) => createHashOf([ru.voice, ru.model, "ru", kind, text, "ru-practice-v1"]);
  const oldSplit = speed => `syllables-aligned-v4-${voice.SYLLABLE_GAP}-${speed}`;
  assert.notEqual(voice.cacheKey("ru", "ко·ро́·ва", "syllables"), ruKey(oldSplit(voice.SLOW_SPEED), "ко·ро́·ва"));
  assert.equal(voice.cacheKey("ru", "коро́ва", true), ruKey(`slow-${voice.SLOW_SPEED}`, "коро́ва"));
  assert.equal(voice.cacheKey("ru", "коро́ва", false), ruKey("normal", "коро́ва"));
  assert.equal(voice.cacheKey("en", "gar·den", "syllables"), createHashOf([en.voice, en.model, "en", oldSplit(voice.SLOW_TEMPO), "gar·den"]));
});

test("the stress mark reaches ElevenLabs but never Piper", () => {
  assert.equal(voice.speakable("ru", "корзи́нка"), "корзинка");
});

test("eleven_v3 slow audio is the normal line slowed by ffmpeg, then served from the cache", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const normal = toneMp3(0.8, 0.05);
  const bodies = [];
  globalThis.fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); return new Response(normal, { status: 200 }); };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    const slow = await voice.synthesizeVoice("kk", "бүркіт", true);
    assert.equal(bodies.length, 1);
    assert.deepEqual(bodies[0].voice_settings, { stability: 1 }, "v3 is asked at normal speed");
    const ratio = measure(slow).voiced / measure(normal).voiced;
    assert.ok(ratio > 1.15 && ratio < 1.35, "atempo 0.8 makes the word 1.25x longer, got " + ratio.toFixed(2));
    await voice.synthesizeVoice("kk", "бүркіт", true);
    await voice.synthesizeVoice("kk", "бүркіт", false);
    assert.equal(bodies.length, 1, "slow and normal both come from the cache now");
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

/** Silent runs of at least `min` seconds strictly inside the voiced part of an mp3 (-40 dB). */
function innerGaps(mp3, min = 0.15) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"], { input: mp3, maxBuffer: 1e8 });
  const loud = [];
  for (let i = 0; i < run.stdout.length / 2; i++) loud.push(Math.abs(run.stdout.readInt16LE(i * 2)) > 328);
  const first = loud.indexOf(true), last = loud.lastIndexOf(true);
  const gaps = [];
  let quiet = 0;
  for (let i = first; i <= last; i++) {
    if (!loud[i]) quiet++;
    else { if (quiet / 8000 >= min) gaps.push(quiet / 8000); quiet = 0; }
  }
  return gaps;
}

/** One word as three back-to-back tones (one per syllable) after `lead` seconds of quiet. */
function wordMp3(syllableSeconds = 0.3, lead = 0.1) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `aevalsrc=0:d=${lead}`,
    ...[300, 500, 700].flatMap(f => ["-f", "lavfi", "-i", `sine=f=${f}:d=${syllableSeconds}`]), "-f", "lavfi", "-i", "aevalsrc=0:d=0.2",
    "-filter_complex", "[0][1][2][3][4]concat=n=5:v=0:a=1,aformat=channel_layouts=mono",
    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"], { maxBuffer: 1e7 });
  assert.equal(run.status, 0);
  return run.stdout;
}

/** ElevenLabs with-timestamps JSON for `text`: letters spread evenly over the three tones, marks take no time. */
function timedResponse(text, syllables, mp3, lead = 0.1, syllableSeconds = 0.3) {
  const characters = [...text];
  const starts = [], ends = [];
  let syllable = 0, inSyllable = 0, t = lead;
  const sizes = syllables.map(part => [...part].filter(ch => /\p{L}/u.test(ch)).length);
  for (const char of characters) {
    if (!/\p{L}/u.test(char)) { starts.push(t); ends.push(t); continue; }
    const step = syllableSeconds / sizes[syllable];
    starts.push(+t.toFixed(4));
    t += step;
    ends.push(+t.toFixed(4));
    if (++inSyllable === sizes[syllable]) { syllable++; inSyllable = 0; }
  }
  return new Response(JSON.stringify({ audio_base64: mp3.toString("base64"),
    alignment: { characters, character_start_times_seconds: starts, character_end_times_seconds: ends } }), { status: 200 });
}

test("a word by syllables: ONE slow request for the whole stressed word, cut at the timings, 300 ms gaps, cached", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const sent = [];
  const word = wordMp3();
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, body });
    return timedResponse(body.text, ["кор", "зи́н", "ка"], word);
  };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  const charged = [];
  try {
    const audio = await voice.synthesizeSyllables("ru", ["кор", "зи́н", "ка"], undefined, chars => { charged.push(chars); return true; });
    assert.equal(sent.length, 1, "one request, not one per syllable");
    assert.match(sent[0].url, /\/with-timestamps\?/u);
    assert.equal(sent[0].body.text, "корзи́нка.", "the whole word with its stress mark");
    assert.deepEqual(sent[0].body.voice_settings, { speed: voice.SLOW_SPEED }, "said slowly");
    assert.deepEqual(charged, ["корзи́нка.".length]);
    assert.equal(sent[0].body.previous_text, "Послушай внимательно.");
    const gaps = innerGaps(audio);
    assert.equal(gaps.length, 2, "two gaps between three syllables: " + gaps.map(g => g.toFixed(2)).join(", "));
    for (const gap of gaps) assert.ok(Math.abs(gap - voice.SYLLABLE_GAP) < 0.06, "gap " + gap.toFixed(3));
    const { voiced } = measure(audio);
    // Three 0.3 s tones; the unstressed vowels are said 1.3x faster, the stressed one 1/0.737 slower
    // (syllableShaping), each fragment trimmed to its exact new length: 0.80 s of voice. (0.95 was
    // ffmpeg 6's atempo, which barely shortened short fragments; ffmpeg 8 shortens them exactly.)
    assert.ok(Math.abs(voiced - 0.80) < 0.08, "every syllable kept whole, voiced " + voiced.toFixed(2));
    await voice.synthesizeSyllables("ru", ["кор", "зи́н", "ка"]);
    await voice.synthesizeVoice("ru", "корзи́нка", true);
    assert.equal(sent.length, 1, "the cut word and the slow word are both served from the cache now");
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("an uninterrupted vowel across plausible Russian timings keeps the exact slow recording", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const word = toneMp3(.9, .1), parts = ["во", "ро́", "на"];
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push(url);
    return timedResponse(JSON.parse(init.body).text, parts, word);
  };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    assert.deepEqual(await voice.synthesizeSyllables("ru", parts), word);
    assert.deepEqual(await voice.synthesizeVoice("ru", parts.join(""), true), word);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].includes(voice.SHYRAQ_VOICES.ru.voice + "/with-timestamps"));
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("Kazakh by syllables: native letters sent as written, pieces slowed by atempo, gaps stay 300 ms", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const sent = [];
  const word = wordMp3(0.24);
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    return timedResponse(body.text, ["қар", "лы", "ғаш"], word, 0.1, 0.24);
  };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    const audio = await voice.synthesizeSyllables("kk", ["қар", "лы", "ғаш"]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].text, "қарлығаш.", "Kazakh letters are not respelled");
    assert.equal(sent[0].language_code, "kk");
    const gaps = innerGaps(audio);
    assert.equal(gaps.length, 2, gaps.join(", "));
    for (const gap of gaps) assert.ok(Math.abs(gap - voice.SYLLABLE_GAP) < 0.06, "gap " + gap.toFixed(3));
    const { voiced } = measure(audio);
    assert.ok(voiced > 0.72 / voice.SLOW_TEMPO * 0.9, "pieces are slowed, voiced " + voiced.toFixed(2));
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("two seconds of quiet that eleven_v3 stretches over the last letter are trimmed off the last syllable", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  // The word, then 2 s of silence; the timings claim the last letter lasts until the very end.
  const word = Buffer.concat([wordMp3(0.24)]);
  const padded = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-af", "apad=pad_dur=2", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"],
    { input: word, maxBuffer: 1e7 }).stdout;
  globalThis.fetch = async (url, init) => {
    const response = await timedResponse(JSON.parse(init.body).text, ["ба", "ла", "пан"], padded, 0.1, 0.24).json();
    const ends = response.alignment.character_end_times_seconds;
    ends[ends.length - 2] = 2.9; // Last letter before the full stop.
    response.alignment.character_start_times_seconds[ends.length - 1] = ends[ends.length - 1] = 2.9;
    return new Response(JSON.stringify(response), { status: 200 });
  };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    const audio = await voice.synthesizeSyllables("kk", ["ба", "ла", "пан"]);
    const { seconds, voiced } = measure(audio);
    // Two inner gaps, 50 ms kept at each edge, and the 250 ms end pad (never the 2 s of silence).
    assert.ok(seconds - voiced < 0.6 + 0.35 + 0.25, `no long tail: ${seconds.toFixed(2)} s with ${voiced.toFixed(2)} s voiced`);
    assert.equal(innerGaps(audio).length, 2);
    const slow = await voice.synthesizeVoice("kk", "балапан", true);
    assert.ok(measure(slow).seconds < 1.4 + 0.25, "the slow word is trimmed too: " + measure(slow).seconds.toFixed(2));
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("timings that do not match, or no timings at all, give the whole slow word: never per-syllable requests", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const sent = [];
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    globalThis.fetch = async (url, init) => {
      sent.push(JSON.parse(init.body).text);
      return timedResponse("собака", ["со", "ба", "ка"], wordMp3());
    };
    const mismatch = await voice.synthesizeSyllables("ru", ["ма", "ши́", "на"]);
    assert.deepEqual(sent, ["маши́на."]);
    assert.equal(innerGaps(mismatch).length, 0, "not split");
    sent.length = 0;
    globalThis.fetch = async (url, init) => {
      sent.push({ url, text: JSON.parse(init.body).text });
      return /with-timestamps/u.test(url) ? new Response("{}", { status: 500 }) : new Response(toneMp3(0.6, 0.05), { status: 200 });
    };
    const whole = await voice.synthesizeSyllables("ru", ["ра", "ке́", "та"]);
    assert.deepEqual(sent.map(request => request.text), ["раке́та.", "раке́та."], "the timed request, then the plain slow word");
    assert.ok(measure(whole).voiced > 0.5);
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("mood: v2 gets voice settings within the documented ranges, v3 one audio tag and the Natural preset", () => {
  for (const mood of voice.MOODS) {
    const ru = voice.elevenRequest("ru", "Привет!", false, mood);
    const { stability, similarity_boost, style, use_speaker_boost, speed } = ru.voice_settings;
    assert.ok(stability >= 0.35 && stability <= 0.55, mood);
    assert.equal(similarity_boost, 0.8);
    assert.ok(style >= 0.2 && style <= 0.45, mood);
    assert.equal(use_speaker_boost, true);
    assert.ok(speed >= 0.95 && speed <= 1.0, mood);
    assert.equal(ru.text, "Привет!", "no tags for Multilingual v2: it would read them aloud");
    assert.equal(ru.language_code, undefined, "Multilingual v2 does not take language_code");
    const kk = voice.elevenRequest("kk", "Сәлем!", false, mood);
    assert.match(kk.text, /^\[(cheerfully|curious|warmly|excited|softly)\] Сәлем!$/u);
    assert.deepEqual(kk.voice_settings, { stability: 0.5 });
    assert.equal(kk.language_code, "kk");
    assert.equal(voice.elevenRequest("en", "Hi!", false, mood).language_code, "en");
  }
  assert.deepEqual(voice.elevenRequest("ru", "Привет!", false), { text: "Привет!", model_id: "eleven_multilingual_v2" }, "no mood: as before");
  assert.equal(voice.elevenRequest("kk", "Сәлем!", false, "angry").text, "Сәлем!", "an unknown mood is ignored");
  assert.deepEqual(voice.elevenRequest("ru", "сло́во", true, "excited").voice_settings, { speed: voice.SLOW_SPEED }, "a taught word stays plain and slow");
  assert.equal(voice.elevenRequest("kk", "сөз", true, "excited").text, "сөз.");
});

const createHashOf = parts => require("node:crypto").createHash("sha256").update(parts.join("\u0000")).digest("hex");

test("Kazakh ң stays distinct from н, including a letter on its own, in the middle and at the end", async () => {
  const { phonemize } = await import("@pipedog/espeak-ng");
  for (const [word, expected] of [
    ["Ң", "ың."], ["оң", "оң."], ["таң", "таң."], ["тыңда", "тыңда."], ["қасыңдамын", "қасыңдамын."],
    ["Жарайсың", "Жара́йсың."], ["білесіңдер", "біле́сіңдер."], ["даусың", "даусың."],
  ]) {
    const body = voice.elevenRequest("kk", word, false);
    assert.deepEqual(body, voice.elevenRequest("kk", word, true));
    assert.equal(body.text, expected);
    assert.equal(body.apply_text_normalization, "off");
    assert.deepEqual(body.voice_settings, { stability: 1 });
    const line = voice.speakable("kk", word);
    const ipa = await phonemize(line, "kk", { separator: { phone: "|", word: "|" }, strip: true });
    assert.match(ipa, /ң$/iu.test(word) ? /ŋ$/u : /ŋ/u, word);
  }
  assert.equal(voice.speakable("kk", "«Ң» дыбысы. Оң, он."), "«ың» дыбысы. Оң, он.");
  const { voice: id, model } = voice.SHYRAQ_VOICES.kk;
  for (const word of ["оң", "он"]) {
    const old = createHashOf([id, model, "kk", "normal", word, "kk-practice-v1"]);
    assert.equal(voice.cacheKey("kk", word, false) === old, word === "он", "only affected words expire");
  }
});

test("Kazakh speech changes direction within a turn without splitting it or changing the teaching voice", () => {
  const chat = voice.elevenRequest("kk", "Сәлем! Мен Шырақпын. Қалың қалай?", false, "cheerful");
  assert.equal(chat.text, "[cheerfully] Сәлем! Мен Шырақпын. [curious] Қалың қалай?");
  assert.deepEqual(chat.voice_settings, { stability: 0.5 });
  assert.equal(voice.elevenRequest("kk", "Жарайсың! Қалай ойлайсың?", false, "proud").text,
    "[excited] Жара́йсың! [curious] Қалай ойла́йсың?");
  assert.equal(voice.elevenRequest("kk", "Қалың қалай?", false, "calm").text, "[softly] Қалың қалай?");
  assert.equal(voice.elevenRequest("kk", "Сәлем! Қалайсың?", false).text, "[cheerfully] Сәлем! [curious] Қала́йсың?");
  assert.equal(voice.elevenRequest("kk", "Абайла!", false).text, "Абайла!");
  assert.equal(voice.elevenRequest("kk", "Сен қалай ойлайсың?", false).text, "[curious] Сен қалай ойла́йсың?");
  assert.equal(voice.elevenRequest("kk", "Саған 15:30 ыңғайлы ма?", false).apply_text_normalization, undefined);
  assert.deepEqual(voice.voiceStyle("kk", true, "curious"), voice.voiceStyle("kk", true, "excited"));
  assert.notDeepEqual(voice.voiceStyle("kk", false, "calm"), voice.voiceStyle("kk", false, "excited"));
});

test("a quiet final ң survives both slow playback and syllable trimming", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  // One 250 ms vowel followed by 200 ms below the usual -50 dB gate and 400 ms of silence.
  const audio = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=300:d=0.45",
    "-af", "volume='if(lt(t,0.25),1,0.02)':eval=frame,apad=pad_dur=0.4",
    "-c:a", "libmp3lame", "-f", "mp3", "pipe:1"]);
  assert.equal(audio.status, 0);
  const ordinary = await voice.slowDown(audio.stdout, undefined, 1);
  const protectedEnd = await voice.slowDown(audio.stdout, undefined, 1, true);
  const cut = await voice.cutSyllables(audio.stdout, [{ start: 0, end: 0.85, nasalEnd: true }], undefined, 0.3, 1);
  for (const clip of [protectedEnd, cut]) {
    const difference = measure(clip).seconds - measure(ordinary).seconds;
    assert.ok(difference > 0.15 && difference < 0.36, "retain the soft tail only, added " + difference);
  }
});

test("a Kazakh tap keeps inner pauses and quiet consonants, excluding later breath and clicks", () => {
  const { kazakhWordEnd } = require("../kk-word-end");
  const sound = (...frames) => Int16Array.from(frames.flatMap(([ms, amplitude]) =>
    Array.from({ length: ms * 16 }, (_, i) => i % 2 ? amplitude : -amplitude)));
  const spoken = [[220, 8000], [170, 0], [140, 2600]];
  const breath = [[100, 0], [220, 360], [160, 0], [5, 18000], [50, 0]];
  for (const [word, release, end] of [
    ["түлкі", [], 0.59],
    ["кемпірдің", [[200, 48]], 0.79],
    ["құс", [[190, 200]], 0.78],
    ["балық", [[100, 0], [80, 300]], 0.77],
  ]) {
    assert.equal(kazakhWordEnd(sound(...spoken, ...release, ...breath), word), end, word);
  }
  assert.equal(kazakhWordEnd(sound(...spoken), "Ертеде"), 0.53, "an immediate stop is left intact");
  assert.equal(kazakhWordEnd(sound([600, 0]), "шал"), null);
  assert.equal(kazakhWordEnd(sound([40, 2000]), "шал"), null);
});

test("only slow Kazakh words expire, reusing the original voice without another synthesis", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const { mkdirSync, writeFileSync, readFileSync } = require("node:fs");
  const { voice: id, model } = voice.SHYRAQ_VOICES.kk;
  const kind = "slow-atempo-" + voice.SLOW_TEMPO, word = "саған";
  const old = createHashOf([id, model, "kk", kind, word, "kk-practice-v1"]);
  assert.notEqual(voice.cacheKey("kk", word, true), old);
  assert.equal(voice.cacheKey("kk", word, true), voice.cacheKey("kk", word, "slow"));
  assert.equal(voice.cacheKey("kk", word, false), createHashOf([id, model, "kk", "normal", word, "kk-practice-v1"]));
  assert.equal(voice.cacheKey("kk", "бір шал", true), createHashOf([id, model, "kk", kind, "бір шал"]));
  // The last 300 ms are 26 dB quieter but still well above the usual -50 dB silence trim.
  const source = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=280:d=0.85",
    "-af", "volume='if(lt(t,0.4),1,if(lt(t,0.55),0,0.05))':eval=frame",
    "-c:a", "libmp3lame", "-f", "mp3", "pipe:1"]);
  assert.equal(source.status, 0);
  const normal = voice.voiceCacheFile("kk", word, false);
  mkdirSync(path.dirname(normal), { recursive: true });
  writeFileSync(normal, source.stdout);
  writeFileSync(path.join(path.dirname(normal), old + ".mp3"), source.stdout);
  const previous = process.env.ELEVENLABS_API_KEY;
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    const render = () => voice.synthesizeVoice("kk", word, true, undefined, () => assert.fail("cache miss"));
    const cleaned = await render();
    assert.deepEqual(await render(), cleaned);
    assert.deepEqual(readFileSync(normal), source.stdout);
    const before = measure(await voice.slowDown(source.stdout)), after = measure(cleaned);
    assert.ok(before.seconds - after.seconds > 0.25, "drop separated breath");
    assert.ok(after.seconds > 0.4 / voice.SLOW_TEMPO + 0.2, "keep the word and microphone pad");
    assert.ok(Math.abs(before.voiced - after.voiced) < 0.04, "keep the voiced sound");
  } finally {
    if (previous === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = previous;
  }
});

test("Kazakh word practice keeps і and accents ре in жібереді, never the personal ending", () => {
  for (const slow of [false, true]) {
    for (const [word, expected] of [
      ["жібереді", "жібере́ді."], ["Жібереді", "Жібере́ді."], ["жібермейді", "жіберме́йді."],
      ["ойлайды", "ойла́йды."], ["ата-анасы", "ата-анасы."], ["балалар", "балалар."],
      ["жіберді", "жіберді."], ["биді", "биді."], ["айды", "айды."],
    ]) {
      assert.deepEqual(voice.elevenRequest("kk", word, slow), {
        text: expected, language_code: "kk", model_id: "eleven_v3", voice_settings: { stability: 1 },
      });
    }
  }
  assert.equal(voice.elevenRequest("kk", "Ол балықты суға жібереді.", false).text, "Ол балықты суға жібереді.");
  assert.equal(voice.elevenRequest("kk", "жібереді", false, "curious").text, "[curious] жібереді");
  assert.equal(voice.speakable("kk", "жібере́ді"), "жібереді");
  const { voice: id, model } = voice.SHYRAQ_VOICES.kk;
  for (const [mode, kind, word] of [
    [false, "normal", "жібереді"], [true, "slow-atempo-" + voice.SLOW_TEMPO, "жібереді"],
    ["syllables", `syllables-${voice.SYLLABLE_VERSION}-${voice.SYLLABLE_GAP}-${voice.SLOW_TEMPO}`, "жі·бе·ре·ді"],
  ]) {
    assert.notEqual(voice.cacheKey("kk", word, mode), createHashOf([id, model, "kk", kind, word]));
  }
});

test("tap and timed playback request the same Kazakh voice, spelling and teaching stress", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const sent = [], charged = [];
  const parts = ["жі", "бе", "ре", "ді"];
  const word = toneMp3(0.96, 0.1);
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, body });
    return url.includes("/with-timestamps") ? timedResponse(body.text, parts, word, 0.1, 0.24) : new Response(word);
  };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  const reserve = n => { charged.push(n); return true; };
  try {
    const slow = await voice.synthesizeVoice("kk", "жібереді", true, undefined, reserve);
    assert.equal(innerGaps(slow).length, 0);
    const cut = await voice.synthesizeSyllables("kk", parts, undefined, reserve);
    assert.equal(innerGaps(cut).length, 3);
    await voice.synthesizeVoice("kk", "жібереді", true, undefined, reserve);
    await voice.synthesizeSyllables("kk", parts, undefined, reserve);
    assert.equal(sent.length, 2);
    assert.ok(sent.every(({ url }) => url.includes("/" + voice.SHYRAQ_VOICES.kk.voice)));
    assert.deepEqual(sent[0].body, sent[1].body);
    assert.equal(sent[0].body.text, "жібере́ді.");
    assert.deepEqual(charged, sent.map(({ body }) => body.text.length));
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("closing punctuation and non-spoken Russian context for word practice", () => {
  assert.equal(voice.elevenRequest("kk", "Сәлем, қалың қалай", false).text, "Сәлем, қалың қалай.");
  assert.equal(voice.elevenRequest("en", "Your turn!", false).text, "Your turn!");
  for (const slow of [false, true]) {
    for (const word of ["корзи́нка", "Жи́ли-бы́ли", "пошёл", "взъеро́шенный"]) {
      const body = voice.elevenRequest("ru", word, slow);
      assert.equal(body.text, word + ".");
      assert.equal(body.previous_text, "Послушай внимательно.");
      assert.equal(body.model_id, "eleven_multilingual_v2");
      assert.deepEqual(body.voice_settings, slow ? { speed: 0.75 } : undefined);
    }
  }
  for (const [language, text, slow, mood] of [
    ["ru", "Молодец", false, "proud"], ["ru", "Уже идём.", false],
    ["ru", "Раз!", false], ["kk", "Балалар келді.", true], ["en", "yellow", true],
  ]) {
    const body = voice.elevenRequest(language, text, slow, mood);
    assert.equal(body.text, text);
    assert.equal(body.previous_text, undefined);
  }
  assert.equal(voice.elevenRequest("en", "Read with me", false, "cheerful").text, "[cheerfully] Read with me.");
});

test("the mood and practice version are part of the cache key; narration keeps its old key", () => {
  const keys = new Set(voice.MOODS.map(mood => voice.cacheKey("ru", "Привет!", false, mood)));
  assert.equal(keys.size, voice.MOODS.length);
  assert.ok(!keys.has(voice.cacheKey("ru", "Привет!", false)));
  assert.equal(voice.cacheKey("ru", "Привет!", false, "nonsense"), voice.cacheKey("ru", "Привет!", false));
  assert.equal(voice.SYLLABLE_VERSION, "aligned-v4");
  assert.notEqual(voice.cacheKey("ru", "кор·зи́н·ка", "syllables"),
    createHashOf([voice.SHYRAQ_VOICES.ru.voice, voice.SHYRAQ_VOICES.ru.model, "ru", `syllables-aligned-v3-${voice.SYLLABLE_GAP}-${voice.SLOW_SPEED}`, "кор·зи́н·ка"]),
    "v3 cuts with a 40 ms «при» are never served again");
  assert.notEqual(voice.cacheKey("ru", "корзи́нка", true),
    createHashOf([voice.SHYRAQ_VOICES.ru.voice, voice.SHYRAQ_VOICES.ru.model, "ru", `slow-${voice.SLOW_SPEED}`, "корзи́нка"]),
    "cached Russian words from before the pronunciation fix must expire");
  for (const [language, text] of [["ru", "Жили дед да баба."], ["kk", "Сәлем, балалар."], ["en", "story"]]) {
    const { voice: id, model } = voice.SHYRAQ_VOICES[language];
    assert.equal(voice.cacheKey(language, text, false), createHashOf([id, model, language, "normal", text]));
  }
  assert.notEqual(voice.cacheKey("ru", "кор·зи́н·ка", "syllables"),
    createHashOf([voice.SHYRAQ_VOICES.ru.voice, voice.SHYRAQ_VOICES.ru.model, "ru", `syllables-aligned-v2-${voice.SYLLABLE_GAP}-${voice.SLOW_SPEED}`, "кор·зи́н·ка"]),
    "v2 audio with the last letter clipped at 0.45 s is never served again");
  const { createHash } = require("node:crypto");
  const { voice: id, model } = voice.SHYRAQ_VOICES.ru;
  const old = createHash("sha256").update([id, model, "ru", "syllables-0.25", "кор·зи́н·ка"].join("\u0000")).digest("hex");
  assert.notEqual(voice.cacheKey("ru", "кор·зи́н·ка", "syllables"), old, "old per-syllable audio is never served");
});

test("Russian and Kazakh lines never reach the English voice; numbers are said in the line's language", async () => {
  const { voiceLanguage, spellNumbers } = require("../spoken-text");
  assert.equal(voiceLanguage("en", "Привет, как дела?"), "ru");
  assert.equal(voiceLanguage("en", "Сәлем, қалың қалай?"), "kk");
  assert.equal(voiceLanguage("en", "Hello, Шырақ!"), "en");
  assert.equal(voiceLanguage("ru", "Hello"), "ru");
  assert.equal(spellNumbers("ru", "Мне 7 лет, а брату 12."), "Мне семь лет, а брату двенадцать.");
  assert.equal(spellNumbers("ru", "В 2025 году"), "В две тысячи двадцать пять году");
  assert.equal(spellNumbers("kk", "Маған 7 жас, ал 135 бет оқыдым."), "Маған жеті жас, ал жүз отыз бес бет оқыдым.");
  assert.equal(spellNumbers("kk", "1999 жыл"), "мың тоғыз жүз тоқсан тоғыз жыл");
  assert.equal(spellNumbers("en", "I have 3 cats and 21 fish, 105 in all."), "I have three cats and twenty-one fish, one hundred and five in all.");
  assert.equal(spellNumbers("ru", "5-й класс, 3,5 яблока, 10:30, 123456"), "5-й класс, 3,5 яблока, 10:30, 123456", "grammar-bound forms stay");
  assert.equal(voice.sayAs("kk", "Шырақ 5 жаста"), "Шырақ бес жаста", "Kazakh letters kept for the Kazakh voice");
  assert.equal(voice.speakable("kk", "Қоян 2"), "Қоян екі");

  const original = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response(toneMp3(0.3, 0.05), { status: 200 }); };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    await voice.synthesizeVoice("en", "Привет, мне 8 лет", false, undefined, undefined, "cheerful");
    assert.ok(sent[0].url.includes(voice.SHYRAQ_VOICES.ru.voice), "the Russian voice, not the English one");
    // A line without closing punctuation is closed, so the voice does not stop as if mid-sentence.
    assert.equal(sent[0].body.text, "Привет, мне восемь лет.");
    assert.equal(sent[0].body.voice_settings.stability, 0.4);
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("the speak route takes a syllable list and refuses a malformed one", async () => {
  const { createSpeechServer } = require("../kazakhstan");
  const usage = mkdtempSync(path.join(tmpdir(), "bookser-usage-"));
  const calls = [];
  const server = createSpeechServer({ verifyToken: async () => "family", usageFile: path.join(usage, "usage.sqlite"),
    synthesize: async (...args) => { calls.push(["line", args[1], args[2], args[5]]); return Buffer.alloc(500); },
    synthesizeParts: async (...args) => { calls.push(["syllables", args[1]]); return Buffer.alloc(500); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const post = body => fetch(`http://127.0.0.1:${server.address().port}/api/speech/speak`, {
    method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: ["кор", "зи́н", "ка"] })).status, 200);
    assert.equal((await post({ language: "ru", text: "корзи́нка", slow: true })).status, 200);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: ["кор", "<b>"] })).status, 400);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: Array(13).fill("ка") })).status, 400);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: [] })).status, 400);
    assert.equal((await post({ language: "ru", text: "Привет!", mood: "curious" })).status, 200);
    assert.equal((await post({ language: "ru", text: "Привет!", mood: "furious" })).status, 400);
    assert.deepEqual(calls, [["syllables", ["кор", "зи́н", "ка"]], ["line", "корзи́нка", true, undefined], ["line", "Привет!", false, "curious"]]);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(usage, { recursive: true, force: true });
  }
});

test("пісіріпті uses the reviewed Azhar take without a key, a second synthesis or stale cached audio", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const { mkdirSync, writeFileSync } = require("node:fs");
  const { kazakhTake, AZHAR } = require("../kk-practice");
  const word = "пісіріпті", syllables = ["пі", "сі", "ріп", "ті"];
  const take = kazakhTake(AZHAR, word);
  const old = createHashOf([AZHAR, "eleven_v3", "kk", "normal", word, "kk-practice-v1"]);
  assert.notEqual(voice.cacheKey("kk", word, false), old);
  const directory = path.join(cache, "kk");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, old + ".mp3"), Buffer.from("stale"));
  const key = process.env.ELEVENLABS_API_KEY;
  const reserve = () => assert.fail("No charge for a recorded word");
  try {
    delete process.env.ELEVENLABS_API_KEY;
    assert.deepEqual(await voice.synthesizeVoice("kk", word, false, undefined, reserve), take.audio);
    const slow = await voice.synthesizeVoice("kk", word, true, undefined, reserve);
    const split = await voice.synthesizeSyllables("kk", syllables, undefined, reserve);
    assert.ok(measure(slow).voiced > measure(take.audio).voiced * 1.1);
    assert.equal(innerGaps(slow).length, 0);
    assert.equal(innerGaps(split).length, 3);
    process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
    assert.deepEqual(await voice.synthesizeVoice("kk", "Пісіріпті", false, undefined, reserve), take.audio);
    assert.deepEqual(await voice.synthesizeVoice("kk", word, true, undefined, reserve), slow);
    assert.deepEqual(await voice.synthesizeSyllables("kk", syllables, undefined, reserve), split);
    assert.notEqual(voice.cacheKey("kk", word, false, "gentle"), voice.cacheKey("kk", word, false));
  } finally {
    if (key === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = key;
  }
});

test("Shyraq retains the original voices and keeps inflection separate from pronunciation", () => {
  if (!process.env.BOOKSER_ELEVEN_VOICE_RU)
    assert.deepEqual(voice.SHYRAQ_VOICES.ru, { voice: "GN4wbsbejSnGSa1AzjH5", model: "eleven_multilingual_v2" });
  if (!process.env.BOOKSER_ELEVEN_VOICE_KK)
    assert.deepEqual(voice.SHYRAQ_VOICES.kk, { voice: "biokABXKofsvZPlKbROC", model: "eleven_v3" });
  const ru = voice.elevenRequest("ru", "Как ты догадался?", false, "curious");
  assert.equal(ru.text, "Как ты догадался?");
  assert.notDeepEqual(ru.voice_settings, voice.elevenRequest("ru", "Как ты догадался?", false, "calm").voice_settings);
  assert.equal(voice.sayAs("ru", "Те́мно-си́няя туча"), "Тёмно-си́няя туча");
  assert.equal(voice.sayAs("ru", "Уже темно."), "Уже темно.");
  assert.equal(voice.elevenRequest("kk", "Ол не дейді?", false, "curious").text, "[curious] Ол не де́йді?");
  assert.equal(voice.elevenRequest("kk", "Ол не де́йді?", false, "curious").text, "[curious] Ол не де́йді?");
  assert.equal(voice.elevenRequest("kk", "Ол балықты суға жібереді.", false, "gentle").text, "[warmly] Ол балықты суға жібере́ді.");
  assert.equal(voice.elevenRequest("kk", "Ол балықты суға жібереді.", false).text, "Ол балықты суға жібереді.");
});

test("unedited Kazakh words keep their original keys and recordings, including syllables and capitals", async () => {
  const { AZHAR, kazakhTake } = require("../kk-practice");
  const word = "Ағайындылар";
  const take = kazakhTake(AZHAR, word);
  assert.equal(take.pronunciationFix, false);
  mkdirSync(path.join(cache, "kk"), { recursive: true });
  for (const slow of [false, true]) {
    const kind = slow ? "slow-atempo-0.8" : "normal";
    const fields = [AZHAR, "eleven_v3", "kk", kind, word, "kk-practice-v1"];
    if (slow) fields.push("kk-word-end-v1");
    const original = Buffer.from("original " + kind);
    assert.equal(voice.cacheKey("kk", word, slow), createHashOf(fields));
    writeFileSync(voice.voiceCacheFile("kk", word, slow), original);
    assert.deepEqual(await voice.synthesizeVoice("kk", word, slow), original);
    assert.deepEqual(await voice.synthesizeVoice("kk", word.toLowerCase(), slow), original);
  }
  const split = take.split;
  const original = Buffer.from("syllables");
  writeFileSync(path.join(cache, "kk", voice.cacheKey("kk", split, "syllables") + ".mp3"), original);
  assert.deepEqual(await voice.synthesizeSyllables("kk", split.split("·")), original);
});

test("an outage uses the exact line in the same voice without poisoning the requested delivery", async () => {
  const key = process.env.ELEVENLABS_API_KEY;
  const saved = globalThis.fetch;
  const initial = voice.voiceStats.piper;
  try {
    for (const [language, text] of [["kk", "Сенің сүйікті түсің қандай?"], ["ru", "Какой цвет тебе нравится?"]]) {
      const old = Buffer.alloc(800, 7), fresh = Buffer.alloc(800, 9);
      mkdirSync(path.join(cache, language), { recursive: true });
      writeFileSync(voice.voiceCacheFile(language, text, false, "cheerful"), old);
      delete process.env.ELEVENLABS_API_KEY;
      const reserve = () => assert.fail("cache hit must not charge");
      assert.deepEqual(await voice.synthesizeVoice(language, text, false, undefined, reserve, "cheerful"), old);
      let temporary = 0;
      const play = () => voice.synthesizeVoice(language, text, false, undefined, undefined, "curious", () => temporary++);
      assert.deepEqual(await play(), old);
      process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
      globalThis.fetch = async () => new Response("{}", { status: 401 });
      assert.deepEqual(await play(), old);
      assert.equal(temporary, 2);
      assert.equal(existsSync(voice.voiceCacheFile(language, text, false, "curious")), false);
      globalThis.fetch = async () => new Response(fresh);
      assert.deepEqual(await play(), fresh);
      assert.equal(temporary, 2);
    }
    assert.equal(voice.voiceStats.piper, initial);
  } finally {
    globalThis.fetch = saved;
    if (key === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = key;
  }
});

test("reviewed дің, қан and ге use the same Azhar take for the tap, warmup and syllables", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const { AZHAR, kazakhTake } = require("../kk-practice");
  assert.equal(voice.SHYRAQ_VOICES.kk.voice, AZHAR);
  const denied = () => assert.fail("the catalogue should not call live synthesis");
  for (const split of ["дәу·лер·дің", "дас·тар·қан·да·ғы", "біл·ге·ні·не"]) {
    const word = split.replaceAll("·", "");
    const take = kazakhTake(AZHAR, word);
    assert.equal(take.pronunciationFix, true);
    assert.equal(kazakhTake(AZHAR, split, true), take);
    assert.deepEqual(await voice.synthesizeVoice("kk", word.toUpperCase(), false, undefined, denied), take.audio);
    assert.ok((await voice.synthesizeVoice("kk", word, true, undefined, denied)).length > 2000);
    assert.ok((await voice.synthesizeSyllables("kk", split.split("·"), undefined, denied)).length > 2000);
  }
});

test("reviewed Russian syllables keep the same Ekaterina replay without a provider request", async () => {
  const { readFileSync } = require("node:fs");
  for (const [file, plan] of [
    ["bear", "мед·ве́дь"], ["fox", "ли·си́ч·ка-·сес·три́ч·ка"],
    ["tight", "те́с·на·я-·пре·те́с·на·я"], ["live", "жи́·ли-·бы́·ли"],
  ]) {
    const expected = readFileSync(path.join(__dirname, "../../server/deploy/ru-practice", file + ".mp3"));
    assert.ok(expected.length > 10000);
    const actual = await voice.synthesizeSyllables("ru", plan.split("·"), undefined, () => assert.fail("no new synthesis"));
    assert.ok(actual.equals(expected), file);
  }
});

test("fox word, slow tap and syllables each use the reviewed recording, even with a stale synthesis cache", async () => {
  const fs = require("node:fs");
  const deny = () => assert.fail("must not call provider");
  const expected = file => fs.readFileSync(path.join(__dirname, "../../server/deploy/ru-practice", file + ".mp3"));
  for (const text of ["Лисичка-сестричка", "лиси́чка-сестри́чка", "Лисичка‑Сестричка"]) {
    for (const slow of [false, true]) {
      const cache = voice.voiceCacheFile("ru", text, slow);
      fs.mkdirSync(path.dirname(cache), { recursive: true });
      fs.writeFileSync(cache, "stale");
      const actual = await voice.synthesizeVoice("ru", text, slow, undefined, deny);
      assert.ok(actual.equals(expected(slow ? "fox-slow" : "fox-word")));
    }
  }
});
