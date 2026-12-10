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
// The hotword list is realistic: the target plus the words around it on the page, as the client
// sends them (the previous word, the target, the next nine).
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { modelDir, openRecognizer, readingHotwords } = require("../model");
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

async function decode() {
  const cases = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8"));
  const vocabulary = [...new Set(cases.filter(row => row.cls === "pos").map(row => row.target))];
  const scores = scoresArg.split(",").map(Number).filter(Boolean);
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

async function latency() {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).filter(row => row.pacing === "fluent").slice(0, 8);
  const speech = manifest.map(row => load(path.join(dir, row.path + ".s16")));
  const context = pageContext("бала", manifest.flatMap(row => row.reference.split(/\s+/)).map(normalizeExpected).filter(Boolean));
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

// The scorecard (scorecard-words.cjs) reuses the page context; run as a script otherwise.
module.exports = { pageContext };
if (require.main === module) (mode === "latency" ? latency() : decode()).catch(error => { console.error(error); process.exitCode = 1; });
