// node --import tsx speech/evaluation/focus-stability.mjs [--clips] [--backend] [--json] [--check] [--fast|--steady] [--motion]
// --mobile=1200 isolates the three library passages (three reading speeds,
// simulated RTT in milliseconds, 12 s to drain late responses). --limited
// uses the mobile client cadence without the optional opening request.
// Add --recordings [--cached] to --backend --motion --steady --limited --mobile=1200
// for a short replay of our three fluent FLEURS fixtures. --cached includes
// recorded compact recognizer updates, assuming a ready model. The primary
// server is simulated in both cases. Does not measure device startup or LTE.
// Paired replay: copy this file into both checkouts and run the same command.
// Also try --backend in the new checkout (requires speech dependencies) to
// measure agreement on live windows. By default replay legacy responses.
// Production audio/CTC alignment, verification and focus, with a scripted decoder.
// The boundaries and errors are prescribed independently of the reader. These
// are stress tests for motion and latency, not measurements of ASR accuracy.
// early = words passed >200 ms before their end (including unseen).
// unseen = passed even before the target started or without saying it at all.
// maxUnseen vs maxAhead = worst overshoot vs lead over the verified cursor.
// back = total distance of the snaps. Count each early/unseen word once per run.
// Focus latency uses the *last* crossing of each word, excluding end of page
// (finish), which always waits for verification. Delay is relative to word end.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ReadingAudio } from "../../src/lib/readingAudio.ts";
import { ReadingFocus } from "../../src/lib/readingFocus.ts";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";

// --motion replays the live audio blocks and the visible marker. The
// default still reports internal revisions, including on older checkouts.
const Motion = process.argv.includes("--motion") ? (await import("../../src/lib/readingMotion.ts")).ReadingMotion : null;
const RATE = 16000;
const mobile = process.argv.find(arg => arg.startsWith("--mobile="))?.slice(9);
const limited = process.argv.includes("--limited");
if (mobile !== undefined && (!/^[1-9]\d*$/u.test(mobile) || Number(mobile) > 2500 || !Motion)) {
  throw Error("Use --motion --mobile=1 to --mobile=2500");
}
const recordings = process.argv.includes("--recordings");
const cached = process.argv.includes("--cached");
if ((cached && !recordings) || (recordings && (!limited || !mobile || !process.argv.includes("--backend"))))
  throw Error("Use --backend --motion --steady --limited --mobile=1200 --recordings [--cached]");
const StableHint = cached ? (await import("../../src/lib/localReadingHints.ts")).StableHint : null;
const agreement = process.argv.includes("--backend") ? (await import("../reading-agreement.js")).readingResult : undefined;
const stories = {
  ru: ["кот шёл по тропе и нашёл дом под большой сосной", "1112121122", "птица"],
  en: ["a cat ran down the path and saw two rabbits", "1111111112", "fox"],
  kk: ["ақ құс таң атқан соң көл жаққа ұшып кетті", "111211222", "алмас"],
};

// Opening lines from the library, including the screenshot's entire first
// page. These syllable counts are fixtures, independent of expectedSyllables.
const library = {
  ru: ["Жили-были дед да баба Была у них курочка Ряба", "411221132"],
  en: ["Once upon a time a little red hen lived on a farm", "121112111111"],
  kk: ["Ертеде Мақта қыз деген қыз болыпты", "321213"],
};

function synthetic(language, speed, scenario) {
  const [page, beats, wrong] = scenario === "library" ? library[language] : stories[language];
  const words = page.split(" "), heard = [];
  if (words.length !== beats.length) throw Error("Missing fixture timing for " + page);
  const burst = ["bursts", "stall", "rewrite"].includes(scenario);
  const count = ["stall", "browser", "rewrite"].includes(scenario) ? 2 : words.length;
  let time = 0.26;
  for (const [i, text] of words.entries()) {
    const start = time, n = Number(beats[i]);
    // A false start or drawn-out, pulsating vowel is still a single word.
    const extra = burst && (i === 2 || i === 6);
    const end = start + speed + (n - 1) * 0.16 + (i % 3) * 0.025 + (extra ? 0.48 : 0);
    heard.push({ text: i === count ? wrong : text, start, end, peaks: n + (extra ? 3 : 0) });
    time = end + 0.035;
    if (i === count) break;
  }
  const samples = new Float32Array(Math.ceil((time + (mobile ? 12 : 3)) * RATE));
  for (const { start, end, peaks } of heard) {
    const interval = (end - start) / peaks;
    for (let i = Math.ceil(start * RATE); i < end * RATE; i++) {
      const t = i / RATE - start, a = 2 * Math.PI * 210 * t;
      samples[i] = 0.15 * Math.sin(Math.PI * (t % interval) / interval) ** 2 *
        (Math.sin(a) + 0.5 * Math.sin(3 * a) + 0.3 * Math.sin(5 * a));
    }
  }
  return { words, heard, samples, count };
}

// Optional acoustic input from the bundled TTS guide, still with scripted text.
// Requires ffmpeg on PATH or FFMPEG=/path/to/ffmpeg. No aligned English clips.
function guide(name) {
  const file = fileURLToPath(new URL("../../src/assets/guide/" + name, import.meta.url));
  const chars = JSON.parse(readFileSync(file + ".timing.json", "utf8"));
  const heard = [];
  for (const match of chars.map(c => c[0]).join("").matchAll(/[\p{L}\p{M}]+/gu)) {
    const text = match[0], start = chars[match.index][1], end = chars[match.index + text.length - 1][2];
    heard.push({ text, start, end });
  }
  const pcm = execFileSync(process.env.BOOKSER_FFMPEG || process.env.FFMPEG || "ffmpeg",
    ["-loglevel", "error", "-i", file + ".mp3", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
  const samples = new Float32Array(pcm.length / 4 + RATE * 3);
  new Uint8Array(samples.buffer).set(pcm);
  return { words: heard.map(w => w.text), heard, samples, count: heard.length };
}

// The partial decoder can revise its unfinished last word. No look can see
// speech after the snapshot was taken, even if its arrival is delayed.
function decode(snapshot, heard) {
  const base = (snapshot.utterance.start + snapshot.offset) / RATE;
  const until = base + snapshot.samples.length / RATE;
  const tokens = [], timestamps = [];
  for (const { start, end, text } of heard) {
    if (start < base || start + 0.08 > until) continue;
    const part = until < end ? text.slice(0, Math.floor(text.length * (until - start) / (end - start))) : text;
    if (!part) continue;
    const last = Math.min(end, until) - base - 0.04;
    if (tokens.length) { tokens.push(" "); timestamps.push(start - base); }
    if (part.length > 1) { tokens.push(part.slice(0, -1)); timestamps.push(start - base); }
    tokens.push(part.at(-1)); timestamps.push(last);
  }
  return { text: tokens.join(""), tokens, timestamps };
}

// See test/fixtures/device-speech/README.md for source recordings and licenses.
// Frozen Vosk 0.0.8 output on 960-sample blocks: changes in cumulative text
// and final word alignments. End times are estimates, not human labels.
// The extra Russian audio beyond the six words is not part of the page.
function recording(language) {
  const {page, bounds, frames} = JSON.parse(readFileSync(new URL("./mobile-clips.json", import.meta.url), "utf8"))[language];
  const pcm = readFileSync(new URL(`../../test/fixtures/device-speech/fluent-${language}.s16`, import.meta.url));
  const samples = new Float32Array(pcm.length / 2 + RATE * 12);
  for (let i = 0; i < pcm.length / 2; i++) samples[i] = pcm.readInt16LE(2*i) / 32768;
  const words = page.split(" ");
  const heard = bounds.map(([from, to], i) => ({
    text: words[i].toLowerCase().replace(/[.,]/gu, ""), start: from / 1000, end: to / 1000,
  }));
  return { words, heard, samples, count: words.length, frames };
}

function replay(language, scenario, fixture, network) {
  const { words, heard, samples, count } = fixture;
  const cursor = new VerifiedReadingCursor(), focus = new ReadingFocus(cursor);
  cursor.setPage(words, 0, limited ? language : undefined);
  focus.setPage(words, language);
  const passed = [], verified = [], premature = new Set(), unseen = new Set(), credited = new Map();
  let time = 0, shown = 0, snaps = 0, back = 0, maxAhead = 0, maxUnseen = 0;
  const marker = Motion && new Motion(mobile ? focus.auditor : undefined);
  if (mobile) marker.reset(0, words);
  const BLOCK = marker ? (language === "ru" && focus.stepInterval ? RATE / 100 : 128) : 341;
  let lastStep = -Infinity;
  function observe() {
    marker?.aim(focus.motionTarget, cursor.cursor, words.length);
    const position = marker ? marker.step(time * 1000, focus.stepInterval?.(marker.index)) :
      cursor.cursor === words.length ? words.length : Math.min(words.length - 1, focus.focus);
    if (marker && position !== shown) {
      if (position !== shown + 1 || time - lastStep < 0.06 - 1e-9) {
        throw Error(language + "/" + scenario + " skipped a word, rewound or moved twice within 60 ms");
      }
      lastStep = time;
    }
    // Do not call all speculative motion a mistake. An already spoken word
    // can still be waiting for verification, especially with a slow link.
    maxAhead = Math.max(maxAhead, position - cursor.cursor);
    if (position < shown) { snaps++; back += shown - position; passed.length = position; }
    for (let i = shown; i < position; i++) {
      passed[i] = time; // Latency uses the stable crossing after any rollback.
      if (i >= count || time < heard[i].end - 0.20) premature.add(i);
      if (i >= count || time < heard[i].start) unseen.add(i);
    }
    const begun = heard.slice(0, count).filter(w => w.start <= time).length;
    maxUnseen = Math.max(maxUnseen, position - begun);
    shown = position;
  }
  function deliver(text, final) {
    const from = cursor.cursor;
    const { accepted, skipped, recovered } = cursor.confirm(text, final);
    for (let i = from; i < cursor.cursor; i++) {
      verified[i] = time;
      if (!skipped.includes(i)) credited.set(i, time);
    }
    for (const i of recovered) credited.set(i, time);
    return accepted;
  }
  if (scenario === "browserClean") {
    for (let i = 0; i < count; i++) {
      time = heard[i].end + network;
      cursor.preview(words.slice(0, i + 1).join(" "));
      focus.heard(words.slice(0, i + 1));
      observe();
    }
    time += 0.35;
    deliver(words.join(" "), true);
    focus.heard([], true);
    observe();
  } else if (scenario === "browser") {
    // Web Speech interim text extends far beyond the two spoken words, is
    // revised to a shorter hypothesis, and only then becomes final.
    const actual = words.slice(0, count).join(" ");
    time = heard[count - 1].end + network;
    for (const interim of [actual, words.slice(0, count + 3).join(" "), actual]) {
      cursor.preview(interim);
      focus.heard(interim.split(" "));
      observe();
      time += 0.15;
    }
    deliver(actual, true);
    focus.heard([], true);
    observe();
  } else {
    const audio = limited ? new ReadingAudio(RATE, language === "en" ? undefined : () => cursor.awaitingRetry, true, language)
      : new ReadingAudio(RATE);
    audio.onTentative = (tail, settle, timing) => focus.heard(tail, settle, timing);
    if (process.argv.includes("--fast") || process.argv.includes("--steady")) {
      focus.predict.setTiming(process.argv.includes("--fast") ? "fast" : "steady");
      audio.tracker.onHop = (...frame) => focus.frame(...frame);
    }
    audio.tracker.onNucleus = n => focus.nucleus(n);
    audio.onBlock = t => focus.tick(t);
    const guard = fixture.frames && StableHint ? new StableHint() : undefined;
    let localAt = 60, localChange = 0, lastPartial = "";
    let pending, previous, rewrite = scenario === "rewrite";
    for (let i = 0; i < samples.length; i += BLOCK) {
      time = (i + BLOCK) / RATE;
      audio.push(samples.subarray(i, i + BLOCK));
      // One block of delivery lag. Repeated hypotheses advance the
      // stability check, never the verifier. No future audio is used.
      while (guard && localChange < fixture.frames.length && localAt + 60 <= time * 1000) {
        const [at, text, final = false] = fixture.frames[localChange];
        const changed = at === localAt;
        if (changed) { localChange++; lastPartial = text; }
        const hint = guard.accept(lastPartial, changed && final, localAt / 1000);
        if (hint !== undefined) focus.streamHint(hint, changed && final, localAt / 1000);
        localAt += 60;
      }
      if (pending && pending.due <= time) {
        const { snapshot, delay } = pending;
        const end = snapshot.utterance.start / RATE + snapshot.end;
        let hypothesis = heard;
        if (rewrite && !snapshot.final && !snapshot.pause && end >= heard[count].start + 0.24) {
          // A *single* CTC partial splits the last, misread word into two
          // plausible page words, both in the unverified right context.
          hypothesis = [...heard.slice(0, count),
            { text: words[count], start: heard[count].start, end: end - 0.13 },
            { text: words[count + 1], start: end - 0.11, end }];
          rewrite = false;
        }
        let result = decode(snapshot, hypothesis);
        if (agreement) {
          // Same 16 kHz overlap as ServerReading.send. The backend only uses
          // sample counts and token timings, so no PCM conversion is needed.
          const current = { ...snapshot, id: (previous?.id ?? 0) + 1 };
          const drop = previous?.utterance === current.utterance ? current.offset - previous.offset : -1;
          const keep = drop < 0 ? 0 : Math.max(0, Math.min(previous.samples.length - drop, current.samples.length));
          result = agreement(result, { previous, current, keep });
          previous = current;
        }
        audio.accept(snapshot, result, delay, deliver);
        pending = undefined;
      }
      observe();
      if (!pending) {
        const snapshot = audio.snapshot(!limited);
        if (!snapshot) continue;
        const delay = network + 0.11 * snapshot.samples.length / RATE;
        pending = { snapshot, delay, due: time + delay };
      }
    }
    if (pending || audio.snapshot(!limited)) throw Error("Replay ended with unfinished audio");
    if (rewrite) throw Error("Did not reach scripted CTC revision");
  }
  // A late final can leave verified words waiting for their next paint.
  while (marker?.pending) { time += 1 / 60; observe(); }
  const ms = (times, n) => heard.slice(0, n).flatMap(({ end }, i) =>
    times[i] === undefined ? [] : [Math.round((times[i] - end) * 1000)]);
  const active = Math.min(count, words.length - 1);
  const latencies = ms(passed, active);
  return {
    words: count, snapped: Number(snaps > 0), snaps, back, premature: premature.size, unseen: unseen.size,
    maxUnseen, maxAhead, missed: count - [...credited.keys()].filter(i => i < count).length,
    falseCredit: [...credited].filter(([i, at]) => i >= count || at < heard[i].start).length,
    unpassed: active - latencies.length,
    focus: latencies, verified: ms(verified, active),
    finish: count === words.length && cursor.cursor === count ? [Math.round((verified.at(-1) - heard.at(-1).end) * 1000)] : [],
  };
}

function summarize(language, scenario, trials) {
  const sum = field => trials.reduce((n, t) => n + t[field], 0);
  const max = field => Math.max(...trials.map(t => t[field]));
  const percentile = (field, p) => {
    const a = trials.flatMap(t => t[field]).sort((a, b) => a - b);
    return a[Math.ceil(p * a.length) - 1] ?? null;
  };
  return {
    language, scenario, runs: trials.length, words: sum("words"), snapped: sum("snapped"), snaps: sum("snaps"),
    back: sum("back"), early: sum("premature"), unseen: sum("unseen"), maxUnseen: max("maxUnseen"),
    maxAhead: max("maxAhead"), missed: sum("missed"), falseCredit: sum("falseCredit"), unpassed: sum("unpassed"),
    focus50ms: percentile("focus", 0.5), focus95ms: percentile("focus", 0.95),
    verified50ms: percentile("verified", 0.5), verified95ms: percentile("verified", 0.95), finish50ms: percentile("finish", 0.5),
  };
}

const rows = [];
for (const language of Object.keys(stories)) {
  if (recordings) {
    const clip = recording(language);
    rows.push(summarize(language, "fluent", [replay(language, "fluent", clip, Number(mobile)/1000)]));
    continue;
  }
  for (const scenario of mobile ? ["library"] : ["clean", "library", "bursts", "stall", "rewrite", "browserClean", "browser", "guide"]) {
    const trials = [];
    if (scenario === "guide") {
      if (language === "en" || !process.argv.includes("--clips")) continue;
      for (const name of ["idle", "praise", "retry", "turn"]) {
        trials.push(replay(language, scenario, guide(language + "-" + name), 0.18));
      }
    } else {
      for (const speed of [0.23, 0.34, 0.49]) {
        const fixture = synthetic(language, speed, scenario);
        for (const network of mobile ? [Number(mobile)/1000] : [0.08, 0.18, 0.35]) trials.push(replay(language, scenario, fixture, network));
      }
    }
    rows.push(summarize(language, scenario, trials));
  }
}
// No nucleus or ASR result. An unvoiced preposition must not move by itself.
rows.push(summarize("ru", "silence", [replay("ru", "silence", {
  words: ["в", "лесу", "жили"], heard: [], samples: new Float32Array(RATE), count: 0,
}, 0.18)]));
if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 2));
else console.table(rows);
// Optional gate for the new engine. Keep the pre-change baseline runnable.
// TTS timestamps are approximate and may cross a voice-activity split.
if (process.argv.includes("--check")) {
  for (const row of rows) {
    const label = row.language + "/" + row.scenario;
    if (row.falseCredit) throw Error(label + " credited an unspoken word");
    if (row.scenario === "guide") continue;
    if (row.missed || row.unpassed) throw Error(label + " did not follow all correctly read words");
    if (Motion && (process.argv.includes("--fast") || process.argv.includes("--steady")) &&
        row.unseen) throw Error(label + " displayed an unspoken step");
    if (row.maxUnseen > 1) throw Error(label + " passed multiple unspoken words");
    if (["clean", "library", "browserClean", "silence"].includes(row.scenario) && (row.snaps || row.early)) {
      throw Error(label + " moved early or snapped back");
    }
  }
}
