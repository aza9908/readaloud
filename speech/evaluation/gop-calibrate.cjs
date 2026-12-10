// Calibrates BOOKSER_GOP_ACCEPT (speech/gop.js), and the veto direction for the record, on real adult read speech from public corpora (FLEURS
// CC BY 4.0, ISSAI KSC CC BY 4.0), as recorded and made child-like (pitch and formants raised 3
// and 5 semitones, tempo kept), never on synthetic speech alone (arXiv 2611.03050: synthetic test
// sets badly overestimate accuracy).
//
// For every word the plain decoder heard exactly as in the reference (3+ letters), on that word's
// stretch of audio:
//   hit     the true word as the page word: share whose lead over every rival is at least m
//           (would be credited by BOOKSER_GOP_ACCEPT)
//   slip    a misreading of it as the page word while the true word is what was said: share with a
//           lead of at least m (a wrong word credited: must stay near 0)
//   keep / refuse  the same leads read the other way, for a veto (not shipped: it failed the gate)
// Usage: node speech/evaluation/gop-calibrate.cjs LANG DIR [DIR ...]   (DIR from reading-prepare.py)
// Prints GOPCAL lines (one per condition) with keep and refuse per margin.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { recognizeReading, answerWords } = require("../model");
const ctc = require("../ctc-model");
const gop = require("../gop");
const verify = require("../verify");

const [language, ...dirs] = process.argv.slice(2);
const MARGINS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10];
const load = file => { const pcm = fs.readFileSync(file); const s = new Float32Array(pcm.length / 2); for (let i = 0; i < s.length; i++) s[i] = pcm.readInt16LE(i * 2) / 32768; return s; };
const hash = text => { let h = 2166136261; for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const words = text => (text.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").match(/[\p{L}\p{M}]+/gu) ?? []);

function childLike(samples, semitones) {
  const factor = 2 ** (semitones / 12);
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0",
    "-af", `asetrate=${Math.round(16000 * factor)},aresample=16000,atempo=${(1 / factor).toFixed(5)}`, "-f", "s16le", "pipe:1"], { input: pcm, maxBuffer: 256 << 20 });
  const out = new Float32Array(run.stdout.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = run.stdout.readInt16LE(i * 2) / 32768;
  return out;
}

let shown = 0;
async function leads(samples, result) {
  const heard = answerWords(result);
  const rows = [];
  for (let index = 0; index < heard.length; index++) {
    const word = verify.fold(heard[index].text);
    if ([...word].length < 3) continue;
    const span = verify.wordSpan(heard, index, samples.length / 16000);
    if (!span) continue;
    const lp = await ctc.logProbs(samples.subarray(Math.round(span.from * 16000), Math.round(span.to * 16000)));
    if (!lp) continue;
    const score = spelled => { const ids = ctc.encodeWord(spelled); return ids ? gop.forwardScore(lp.data, lp.frames, lp.vocabulary, lp.blank, ids) : -Infinity; };
    const rivalsOf = target => gop.competitors(target, language).map(rival => ({ word: rival, score: score(rival) })).filter(r => Number.isFinite(r.score) && r.score > -1e29);
    const mine = gop.decide(score(word), rivalsOf(word), 0);
    const own = mine.lead;
    if (own !== null && own < -2 && shown++ < 12) console.log(`LOST ${word} to ${mine.rival} by ${-own}`);
    // The misreading: a rival of the true word whose own rivals include the true word.
    const options = gop.competitors(word, language).filter(rival => [...rival].length >= 3 && gop.competitors(rival, language).includes(word));
    const misread = options[hash(word) % Math.max(1, options.length)];
    const wrong = misread ? gop.decide(score(misread), rivalsOf(misread), 0).lead : undefined;
    rows.push({ word, own, misread, wrong });
  }
  return rows;
}

(async () => {
  await ctc.open();
  const conditions = { adult: s => s, "child+3": s => childLike(s, 3), "child+5": s => childLike(s, 5) };
  const collected = Object.fromEntries(Object.keys(conditions).map(name => [name, []]));
  for (const dir of dirs) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    for (const row of manifest) {
      const reference = new Set(words(row.reference));
      const original = load(path.join(dir, row.path + ".s16"));
      for (const [name, make] of Object.entries(conditions)) {
        const samples = make(original);
        const result = await recognizeReading(samples, language, [], { gopAccept: null, verify: null, contextSources: [], pitch: null });
        // Only words the plain decoder heard as the reference has them: the audio really holds them.
        const rows = (await leads(samples, result)).filter(r => reference.has(r.word));
        collected[name].push(...rows);
      }
    }
  }
  for (const [name, rows] of Object.entries(collected)) {
    const own = rows.map(r => r.own).filter(v => v !== null && v !== undefined);
    const wrong = rows.map(r => r.wrong).filter(v => v !== null && v !== undefined);
    const keep = Object.fromEntries(MARGINS.map(m => [m, +(100 * own.filter(v => v >= -m).length / Math.max(1, own.length)).toFixed(1)]));
    const refuse = Object.fromEntries(MARGINS.map(m => [m, +(100 * wrong.filter(v => v < -m).length / Math.max(1, wrong.length)).toFixed(1)]));
    // Accept direction (BOOKSER_GOP_ACCEPT): credited at lead ≥ m. "hit" for true words, "slip" for misreadings.
    const hit = Object.fromEntries(MARGINS.map(m => [m, +(100 * own.filter(v => v >= m).length / Math.max(1, own.length)).toFixed(1)]));
    const slip = Object.fromEntries(MARGINS.map(m => [m, +(100 * wrong.filter(v => v >= m).length / Math.max(1, wrong.length)).toFixed(1)]));
    console.log("GOPCAL " + JSON.stringify({ language, condition: name, words: own.length, misreadings: wrong.length, keep, refuse, hit, slip }));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
