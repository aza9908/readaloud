// Runs the production decoder (speech/model.js) over the word benchmark of word-cases.mjs, in the
// variants the text-aware reading compares:
//   greedy     greedy_search, no text (what production did before)
//   beam       modified_beam_search without hotwords (the search alone)
//   hot:S      modified_beam_search with the expected word and its page neighbours as hotwords,
//              total bonus S per word (speech/hotwords.js)
//
//   node production-words.cjs decode LANG DIR OUT.json [SHARD/OF] [SCORES] [EVERY]
//     one decode per case and variant; writes {cases:[{i, v:{variant:{t,k,p,ms}}}], info}
//   node production-words.cjs latency LANG BOOK_DIR OUT.json
//     decode time of 1 s, 2 s and 4 s windows per variant, with 1 and 4 threads
//
// BENCH_SET=levers decodes the levers of the second-opinion work instead (speech/context.js,
// speech/pitch.js, speech/verify.js), all through the production recognizeReading:
//   hot2:S     the shipped decoder (beam 2 + page words), no lever: the "before"
//   ctxS:S     + the session tail before the window (the previous page word in the same voice)
//   ctxV:S     + the fixed context word spoken by Piper (BOOKSER_CONTEXT_VOICE)
//   sh2, sh3   + the window lowered by 2 / 3 semitones (always; word-score applies the F0 trigger)
//   rb3        + lowered by 3 semitones with formants kept (ffmpeg rubberband), when available
// and for the first three the second-opinion features of the word at the cursor (CTC model).
//
// The hotword list is realistic: the target plus the words around it on the page, as the client
// sends them (the previous word, the target, the next nine).
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { spawnSync } = require("node:child_process");
const { modelDir, openRecognizer, readingHotwords, recognizeReading, secondOpinion, wordEvidence, answerWords } = require("../model");
const { estimateF0, shiftPitch } = require("../pitch");
const ctc = require("../ctc-model");
const { HotwordSpeller, normalizeExpected } = require("../hotwords");

const [mode, language, dir, out, shardArg = "0/1", scoresArg = "1.5,3,4.5,6", everyArg = "1"] = process.argv.slice(2);
const [shard, of] = shardArg.split("/").map(Number);
const load = file => { const pcm = fs.readFileSync(file); const s = new Float32Array(pcm.length / 2); for (let i = 0; i < s.length; i++) s[i] = pcm.readInt16LE(i * 2) / 32768; return s; };
const hash = text => { let h = 2166136261; for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };

/** Page context for a target word: ten page words with the target among them, deterministic per target. */
function pageContext(target, vocabulary, exclude, previous) {
  const words = [target];
  if (previous && previous !== target) words.push(previous);
  let n = hash("ctx:" + target);
  while (words.length < 10) {
    const word = vocabulary[n % vocabulary.length];
    n = (n * 1103515245 + 12345) & 0x7fffffff;
    if (!words.includes(word) && word !== exclude) words.push(word);
  }
  // The target sits second, like a word the cursor waits on after the previous one.
  const at = 1 + (hash("at:" + target) % 3);
  words.splice(at, 0, words.shift());
  // The previous page word comes first, as the client sends it.
  if (previous && previous !== target) { words.splice(words.indexOf(previous), 1); words.unshift(previous); }
  return words.map(normalizeExpected);
}

async function decodeOnce(recognizer, samples, hotwords) {
  const started = performance.now();
  const stream = hotwords ? recognizer.createStream(hotwords) : recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  const result = await recognizer.decodeAsync(stream);
  return { t: result.text.trim(), k: result.tokens, p: (result.ys_log_probs ?? []).map(v => +v.toFixed(2)), ms: Math.round(performance.now() - started) };
}

/** ffmpeg rubberband pitch shift with formants preserved, or undefined when the build lacks it. */
function rubberband(samples, semitones) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0",
    "-af", `rubberband=pitch=${(2 ** (semitones / 12)).toFixed(5)}:formant=preserved`, "-f", "s16le", "pipe:1"], { input: pcm, maxBuffer: 64 << 20 });
  if (run.status !== 0 || !run.stdout.length) return undefined;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < Math.min(out.length, run.stdout.length >> 1); i++) out[i] = run.stdout.readInt16LE(i * 2) / 32768;
  return out;
}

const OFF = { pitch: null, verify: null, contextSources: [] };
const CHECK_ALL = { perLetter: 1e9, margin: 1e9 };

/** One production decode with the given options; with `check`, also the second-opinion features. */
async function lever(samples, expect, options, check) {
  const started = performance.now();
  let firstProb, hadContext = false;
  const inspect = (answer, info) => {
    hadContext = info.context;
    const words = answerWords(answer);
    const probs = answer.ys_log_probs;
    if (words[0] && probs?.length === answer.tokens.length) {
      const pieces = probs.slice(words[0].first, words[0].last + 1);
      firstProb = +(pieces.reduce((a, b) => a + b, 0) / pieces.length).toFixed(3);
    }
  };
  const result = await recognizeReading(samples, language, expect, { ...OFF, ...options, inspect });
  const answer = { t: result.text, ms: Math.round(performance.now() - started), fp: firstProb, c: hadContext ? 1 : 0 };
  if (check && process.env.BENCH_CHECK !== "0") {
    let info;
    const checked = await secondOpinion(samples, result, check.expect, check.at, CHECK_ALL, details => { info = details; });
    if (info) { answer.vf = { l: info.loss, d: info.lead, f: info.frames, n: info.letters }; answer.vt = checked.text; }
    // Veto evidence: the cursor word heard exactly at the window's start (the place the context
    // bias acts on); its CTC loss tells whether the audio really holds that word.
    const words = answerWords(result);
    const at = words.findIndex(word => normalizeExpected(word.text) === check.expect[check.at]);
    if (at === 0 || (at > 0 && normalizeExpected(words[at - 1].text) === check.expect[check.at - 1])) {
      const evidence = await wordEvidence(samples, words, at, check.expect[check.at], CHECK_ALL);
      if (evidence) answer.vk = evidence.loss;
    }
  }
  return answer;
}

async function decodeLevers(cases, mine, vocabulary, scores) {
  const score = scores[0] ?? 3;
  // The fixed context word, spoken once by the production code (speech/context-voice.js).
  const { synthesize, lastFailure } = require("../context-voice");
  const word = await synthesize();
  console.log("CONTEXTWORD " + JSON.stringify({ seconds: word ? +(word.length / 16000).toFixed(2) : null, failure: word ? undefined : lastFailure() }));
  const hasRubberband = !!rubberband(new Float32Array(16000), -3);
  console.log("RUBBERBAND " + hasRubberband + " CTC " + ctc.available());
  // A previous page word in the same voice and pitch: the session tail a reading session would hold.
  const clips = new Map();
  for (const row of cases) if (row.cls === "pos" && (row.sub === "plain" || row.sub.startsWith("pitch"))) {
    const key = row.voice + "|" + row.pitch;
    if (!clips.has(key)) clips.set(key, []);
    clips.get(key).push(row);
  }
  const previousClip = row => {
    const list = clips.get(row.voice + "|" + row.pitch) ?? clips.get([...clips.keys()][0]);
    const pick = list.filter(other => other.target !== row.target && other.target !== row.said);
    const other = pick[hash("tail:" + row.id) % pick.length];
    const audio = load(path.join(dir, other.audio + ".s16"));
    // The clip has 0.3 s of room noise on both sides; keep the word and its last 0.9 s.
    const end = audio.length - Math.round(16000 * 0.3);
    const tail = seconds => audio.slice(Math.max(Math.round(16000 * 0.3), end - Math.round(16000 * seconds)), end);
    return { word: other.target, samples: tail(0.9), short: tail(0.45) };
  };
  const result = [];
  let done = 0;
  for (const row of mine) {
    const samples = load(path.join(dir, row.audio + ".s16"));
    const tail = row.context ? undefined : previousClip(row);
    const previous = row.context ?? tail.word;
    // The client sends the previous page word first, then the cursor word.
    const expect = pageContext(row.target, vocabulary, row.said, previous);
    const check = { expect: [previous, row.target].map(normalizeExpected), at: 1 };
    const answer = { i: row.id, f0: Math.round(estimateF0(samples)), v: {} };
    // Variants (BENCH_LEVERS picks some): context source and length, and the bonus of a window with context.
    const session = (clip) => ({ contextSources: ["session"], session: { recent: () => clip } });
    const variants = {
      ["hot2:" + score]: [samples, {}],
      ["ctxS:" + score]: [samples, session(tail?.samples)],
      ["ctxS45:" + score]: [samples, session(tail?.short)],
      ["ctxS:2"]: [samples, { ...session(tail?.samples), contextScore: 2 }],
      ["ctxS:1.5"]: [samples, { ...session(tail?.samples), contextScore: 1.5 }],
      ["ctxS45:2"]: [samples, { ...session(tail?.short), contextScore: 2 }],
      ["ctxV:" + score]: [samples, { contextSources: ["voice"], contextWord: word }],
      ["ctxV:2"]: [samples, { contextSources: ["voice"], contextWord: word, contextScore: 2 }],
      sh2: [() => shiftPitch(samples, -2), {}],
      sh3: [() => shiftPitch(samples, -3), {}],
      rb3: [() => rubberband(samples, -3) ?? samples, {}],
    };
    const wanted = (process.env.BENCH_LEVERS ?? Object.keys(variants).join(",")).split(",");
    for (const name of wanted) {
      if (!variants[name] || (name === "rb3" && !hasRubberband)) continue;
      const [audio, options] = variants[name];
      answer.v[name] = await lever(typeof audio === "function" ? audio() : audio, expect, options, name.startsWith("sh") || name.startsWith("rb") ? undefined : check);
    }
    result.push(answer);
    if (++done % 25 === 0 || done === mine.length) {
      fs.writeFileSync(out, JSON.stringify({ language, shard: shardArg, set: "levers", cases: result }));
      console.log(`decoded ${done}/${mine.length} (last ${Object.entries(answer.v).map(([k, v]) => k + " " + v.ms + "ms").join(", ")})`);
    }
  }
}

async function decode() {
  const cases = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8"));
  const vocabulary = [...new Set(cases.filter(row => row.cls === "pos").map(row => row.target))];
  const scores = scoresArg.split(",").map(Number).filter(Boolean);
  if (process.env.BENCH_SET === "levers") {
    const every = Number(everyArg);
    const mine = cases.filter(row => row.cls === "noise" || row.id % every === 0).filter((_, i) => i % of === shard);
    return decodeLevers(cases, mine, vocabulary, scores);
  }
  const greedy = openRecognizer(modelDir, { beam: false });
  const beam = process.env.BENCH_FOUR_PATHS === "1" ? openRecognizer(modelDir, { beam: true, paths: 4 }) : undefined;
  const beam2 = openRecognizer(modelDir, { beam: true, paths: 2 });
  const tokens = fs.readFileSync(path.join(modelDir, "tokens.txt"), "utf8").split("\n").filter(Boolean).map(line => line.slice(0, line.lastIndexOf(" ")));
  const speller = HotwordSpeller.fromTokensFile(path.join(modelDir, "tokens.txt"));
  // Which scripts the vocabulary spells: English hotwords need lowercase Latin pieces (and "'" for don't).
  const info = { tokens: tokens.length, head: tokens.slice(0, 24), tail: tokens.slice(-8), sample: readingHotwords(["кот", "бала"], 3),
    latin: tokens.filter(token => /[a-z]/u.test(token)).length, upperLatin: tokens.filter(token => /[A-Z]/u.test(token)).length,
    apostrophe: tokens.filter(token => /['’]/u.test(token)), english: readingHotwords(["don't", "rocket", "the"], 3) };
  console.log("HOTINFO " + JSON.stringify(info));
  const every = Number(everyArg);
  const mine = cases.filter(row => row.cls === "noise" || row.id % every === 0).filter((_, i) => i % of === shard);
  const result = [];
  let done = 0, shown = 0, spelled = 0, spellable = 0;
  for (const row of mine) {
    const samples = load(path.join(dir, row.audio + ".s16"));
    const context = pageContext(row.target, vocabulary, row.said, row.context);
    const answer = { i: row.id, v: {} };
    answer.v.greedy = await decodeOnce(greedy, samples);
    answer.v.beam2 = await decodeOnce(beam2, samples);
    for (const score of scores) answer.v["hot2:" + score] = await decodeOnce(beam2, samples, readingHotwords(context, score));
    if (process.env.BENCH_FOUR_PATHS === "1") {
      answer.v.beam = await decodeOnce(beam, samples);
      for (const score of scores) answer.v["hot:" + score] = await decodeOnce(beam, samples, readingHotwords(context, score));
    }
    // Upper bound: only the target word (and the word before it) is biased, no page neighbours.
    answer.v["only:" + scores[0]] = await decodeOnce(beam2, samples, readingHotwords(row.context ? [row.context, row.target] : [row.target], scores[0]));
    result.push(answer);
    // Diagnostics in the log: is the model's own spelling of a word among the spellings we bias?
    if (row.cls === "pos") {
      const heard = answer.v.greedy;
      if (!row.context && normalizeExpected(heard.t) === row.target) {
        spellable++;
        const own = heard.k.join(" ");
        if (speller.segmentations(row.target).some(pieces => pieces.join(" ") === own)) spelled++;
        else if (shown < 12) { shown++; console.log(`SPELLING ${row.target}: model ${JSON.stringify(heard.k)} ours ${JSON.stringify(speller.segmentations(row.target).map(p => p.join(" ")))}`); }
      } else if (!row.context && normalizeExpected(heard.t) !== row.target && shown < 40) {
        shown++;
        console.log(`MISS ${row.target} (${row.voice} +${row.pitch}): greedy «${heard.t}» ${JSON.stringify(heard.k)} p=${JSON.stringify(heard.p)} | beam2 «${answer.v.beam2.t}» | hot2 «${answer.v["hot2:" + scores[0]].t}» | only «${answer.v["only:" + scores[0]].t}»`);
      }
    }
    // Written as it goes, so a run cut short still leaves data to score.
    if (++done % 25 === 0 || done === mine.length) {
      fs.writeFileSync(out, JSON.stringify({ language, shard: shardArg, info, cases: result }));
      console.log(`decoded ${done}/${mine.length} (last ${Object.entries(answer.v).map(([k, v]) => k + " " + v.ms + "ms").join(", ")})`);
    }
  }
  console.log(`SPELLED ${spelled}/${spellable} correctly heard words use one of our spellings`);
}

/** Decode time of the levers on 2 s windows (1 thread, like production), and the memory they add. */
async function leverLatency(speech, context) {
  const rss = () => Math.round(process.memoryUsage().rss / 1048576);
  const report = { rssBeforeMb: rss() };
  const { synthesize } = require("../context-voice");
  const word = await synthesize();
  const tail = speech[1].subarray(0, Math.round(16000 * 0.9));
  const median = async (fn) => {
    const times = [];
    await fn(speech[0]);
    for (const clip of speech) { const started = performance.now(); await fn(clip); times.push(performance.now() - started); }
    times.sort((a, b) => a - b);
    return Math.round(times[Math.floor(times.length / 2)]);
  };
  const two = clip => clip.subarray(0, Math.min(clip.length, 32000));
  report.base = await median(clip => recognizeReading(two(clip), language, context, OFF));
  report.rssDecoderMb = rss();
  report.contextWord = await median(clip => recognizeReading(two(clip), language, context, { ...OFF, contextSources: ["voice"], contextWord: word }));
  report.contextTail = await median(clip => recognizeReading(two(clip), language, context, { ...OFF, contextSources: ["session"], session: { recent: () => tail } }));
  const shortTail = tail.subarray(tail.length - Math.round(16000 * 0.45));
  report.contextTail45 = await median(clip => recognizeReading(two(clip), language, context, { ...OFF, contextSources: ["session"], session: { recent: () => shortTail } }));
  report.contextWordSeconds = word ? +(word.length / 16000).toFixed(2) : null;
  report.pitchShiftOnly = await median(async clip => { shiftPitch(two(clip), -3); });
  report.f0Only = await median(async clip => { estimateF0(two(clip)); });
  if (ctc.available()) {
    await ctc.open();
    report.rssCtcLoadedMb = rss();
    report.ctcSegment08 = await median(async clip => { await ctc.logProbs(clip.subarray(0, 12800)); });
    report.ctcSegment12 = await median(async clip => { await ctc.logProbs(clip.subarray(0, 19200)); });
    report.featuresOnly08 = await median(async clip => { ctc.features(clip.subarray(0, 12800)); });
    report.rssCtcUsedMb = rss();
  }
  console.log("LEVERLATENCY " + JSON.stringify({ language, ...report }));
  return report;
}

async function latency() {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).filter(row => row.pacing === "fluent").slice(0, 8);
  const speech = manifest.map(row => load(path.join(dir, row.path + ".s16")));
  const context = pageContext("бала", manifest.flatMap(row => row.reference.split(/\s+/)).map(normalizeExpected).filter(Boolean));
  if (process.env.BENCH_SET === "levers") {
    const levers = await leverLatency(speech, context);
    fs.writeFileSync(out, JSON.stringify({ language, levers }));
    return;
  }
  const report = {};
  for (const threads of [1, 4]) {
    const greedy = openRecognizer(modelDir, { beam: false, numThreads: threads });
    const beam = openRecognizer(modelDir, { beam: true, numThreads: threads, paths: 4 });
    const beam2 = openRecognizer(modelDir, { beam: true, numThreads: threads, paths: 2 });
    const variants = { greedy: [greedy], beam: [beam], beam2: [beam2], "hot:3": [beam, readingHotwords(context, 3)], "hot2:3": [beam2, readingHotwords(context, 3)],
      "hot2:1.5": [beam2, readingHotwords(context, 1.5)], "only2:3": [beam2, readingHotwords(["бала"], 3)] };
    for (const [name, [recognizer, hotwords]] of Object.entries(variants)) {
      for (const seconds of [1, 2, 4]) {
        const times = [];
        for (const clip of speech) {
          const window = clip.subarray(0, Math.min(clip.length, 16000 * seconds));
          if (!times.length) await decodeOnce(recognizer, window, hotwords);
          times.push((await decodeOnce(recognizer, window, hotwords)).ms);
        }
        times.sort((a, b) => a - b);
        report[`${name}/${threads}t/${seconds}s`] = times[Math.floor(times.length / 2)];
      }
    }
  }
  console.log("LATENCY " + JSON.stringify({ language, ...report }));
  fs.writeFileSync(out, JSON.stringify({ language, report }));
}

(mode === "latency" ? latency() : decode()).catch(error => { console.error(error); process.exitCode = 1; });
