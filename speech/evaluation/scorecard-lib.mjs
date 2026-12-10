// The ASR scorecard's metrics, comparison and gate (SCORECARD.md). Pure: no files, no model.
// scorecard.mjs collects the measurements into this shape; scorecard-gate.mjs and the tests use the
// gate. A scorecard is { schema, date, label, commit, env, data, languages: { ru: { metrics, counts } },
// shared: { metrics } }: every metric a number, every rate metric with the count it is a share of.

export const LANGUAGES = ["ru", "kk", "en"];

// better: "up" or "down". unit "%" deltas are in points, "ms"/"s" deltas are relative.
export const METRICS = [
  { key: "accept.alone", label: "accept", unit: "%", better: "up", text: "word said alone credited (word benchmark)" },
  { key: "accept.afterWord", label: "accept after a word", unit: "%", better: "up", text: "word said after the previous page word credited" },
  { key: "accept.readingWord", label: "reading credit, word by word", unit: "%", better: "up", text: "page words credited, reader pausing after every word" },
  { key: "accept.readingFluent", label: "reading credit, fluent", unit: "%", better: "up", text: "page words credited, fluent reading" },
  { key: "abstain.alone", label: "asked to repeat (correct word)", unit: "%", better: "down", text: "a correctly read word answered as not understood: no credit, no miss (not gated)" },
  { key: "fa.all", label: "FA", unit: "%", better: "down", text: "any wrong sound said alone credited as the cursor word" },
  { key: "fa.near", label: "FA near word", unit: "%", better: "down", text: "a word one letter away, said alone" },
  { key: "fa.nearAfterWord", label: "FA near word after a word", unit: "%", better: "down", text: "a near word said after the previous page word" },
  { key: "fa.random", label: "FA other word", unit: "%", better: "down", text: "a different book word of similar length" },
  { key: "fa.trunc", label: "FA truncated", unit: "%", better: "down", text: "only the first syllable, or the word cut off" },
  { key: "fa.noise", label: "FA noise", unit: "%", better: "down", text: "silence, hiss, hum, taps, rumble" },
  { key: "fa.skip", label: "FA skipped word", unit: "%", better: "down", text: "a page word left out in connected reading is credited" },
  { key: "fa.substitute", label: "FA substituted word", unit: "%", better: "down", text: "a page word replaced by another book word in connected reading is credited" },
  { key: "fa.silence", label: "FA silent page", unit: "%", better: "down", text: "a page with only room noise gets any word credited" },
  { key: "pages.word", label: "pages finished, word by word", unit: "%", better: "up", text: "a perfect reader reaches the end of the page" },
  { key: "pages.fluent", label: "pages finished, fluent", unit: "%", better: "up", text: "" },
  { key: "pages.cleanWord", label: "pages with every word credited, word by word", unit: "%", better: "up", text: "" },
  { key: "pages.afterSkip", label: "pages finished after a skipped word", unit: "%", better: "up", text: "the cursor follows the reader past a left-out word" },
  { key: "stalls.word", label: "stalls per page, word by word", unit: "/page", better: "down", text: "cursor sits > 1.5 s on a word the reader finished" },
  { key: "stalls.fluent", label: "stalls per page, fluent", unit: "/page", better: "down", text: "" },
  { key: "drift.word", label: "drift behind, word by word", unit: "words", better: "down", text: "mean words the cursor is behind the reader" },
  { key: "drift.fluent", label: "drift behind, fluent", unit: "words", better: "down", text: "" },
  { key: "drift.ahead", label: "drift ahead (max)", unit: "words", better: "down", text: "most words the cursor ever ran ahead of the reader" },
  { key: "lag.word", label: "credit lag median, word by word", unit: "s", better: "down", text: "end of a word to its credit" },
  { key: "highlight.creditWord", label: "latency to highlight (credit), word by word, median", unit: "sec", better: "down", text: "end of a word in the audio to the server's credit of it" },
  { key: "highlight.creditWordP90", label: "latency to highlight (credit), word by word, p90", unit: "sec", better: "down", text: "" },
  { key: "highlight.creditFluent", label: "latency to highlight (credit), fluent, median", unit: "sec", better: "down", text: "" },
  { key: "highlight.creditFluentP90", label: "latency to highlight (credit), fluent, p90", unit: "sec", better: "down", text: "" },
  { key: "highlight.focusWord", label: "latency to focus (partial result), word by word, median", unit: "sec", better: "down", text: "end of a word to the purple focus moving past it" },
  { key: "highlight.focusFluent", label: "latency to focus (partial result), fluent, median", unit: "sec", better: "down", text: "" },
  { key: "wer.fleurs", label: "FLEURS WER", unit: "%", better: "down", text: "free transcription, no page text (base model)" },
  { key: "cer.fleurs", label: "FLEURS CER", unit: "%", better: "down", text: "" },
  { key: "wer.ksc", label: "KSC WER", unit: "%", better: "down", text: "ISSAI Kazakh Speech Corpus test sample (kk only)" },
  { key: "cer.ksc", label: "KSC CER", unit: "%", better: "down", text: "" },
  { key: "latency.p50", label: "decode p50, 2 s window", unit: "ms", better: "down", text: "1 thread, GitHub runner" },
  { key: "latency.p95", label: "decode p95, 2 s window", unit: "ms", better: "down", text: "1 thread, GitHub runner" },
  { key: "slice.adult", label: "accept, adult voice", unit: "%", better: "up", text: "" },
  { key: "slice.child", label: "accept, child-like pitch (+4/+6 st)", unit: "%", better: "up", text: "" },
  { key: "slice.fast", label: "accept, fast (x1.25)", unit: "%", better: "up", text: "" },
  { key: "slice.slow", label: "accept, slow (x0.8)", unit: "%", better: "up", text: "" },
  { key: "slice.snr20", label: "accept, noise 20 dB", unit: "%", better: "up", text: "" },
  { key: "slice.snr10", label: "accept, noise 10 dB", unit: "%", better: "up", text: "" },
  { key: "slice.hard", label: "accept, hardest words", unit: "%", better: "up", text: "kk: 2+ Kazakh letters; ru: homographs, 4+ syllables; en: 3+ syllables" },
  { key: "sliceFa.fast", label: "FA, fast", unit: "%", better: "down", text: "" },
  { key: "sliceFa.slow", label: "FA, slow", unit: "%", better: "down", text: "" },
  { key: "sliceFa.snr20", label: "FA, noise 20 dB", unit: "%", better: "down", text: "" },
  { key: "sliceFa.snr10", label: "FA, noise 10 dB", unit: "%", better: "down", text: "" },
  { key: "sliceFa.hard", label: "FA, hardest words", unit: "%", better: "down", text: "" },
];
export const SHARED = [
  { key: "load.p95", label: "load test p95, 16 readers", unit: "s", better: "down", text: "answer time, 4 decodes x 1 thread, kk requests with page words" },
  { key: "load.p50", label: "load test p50, 16 readers", unit: "s", better: "down", text: "" },
];
const BY_KEY = new Map([...METRICS, ...SHARED].map(metric => [metric.key, metric]));
export const metricInfo = key => BY_KEY.get(key);

// ── gate thresholds (justified in SCORECARD.md) ──
export const THRESHOLDS = {
  faAll: 1.0,            // points: owner's rule, overall false acceptance may grow by at most 1 point
  faType: 2.0,           // points per FA type and FA slice, or
  faTypeCases: 2,        // ... at most this many more cases, whichever is larger (small samples)
  acceptDrop: 0.5,       // points: no language may lose more on accept.alone / accept.afterWord
  readingDrop: 1.0,      // points (or 2 words) of connected-reading credit
  readingDropWords: 2,
  sliceDrop: 3.0,        // points (or 3 cases) on a robustness slice
  sliceDropCases: 3,
  pagesDrop: 1,          // pages of the simulator (24 per pacing)
  stallsRise: 0.25,      // stall episodes per page
  latency: 1.2,          // p95 ratio, 2 s window decode and load test
  highlightRise: 0.15,   // seconds of latency to highlight (credit, p90): what a fast reader sees
  werRise: 1.0,          // points of base-model WER (FLEURS, KSC)
  gainAccept: 0.5,       // points: mean accept.alone gain over the languages, or
  gainReading: 1.0,      // points: mean connected-reading (word by word) gain, or
  gainLatency: 0.9,      // every language's p95 at most 90 % of the baseline with no accuracy loss
};

const round = (value, digits = 1) => Number.isFinite(value) ? +value.toFixed(digits) : value;
const isRelative = unit => unit === "ms" || unit === "s";

/** Value of a metric in a scorecard, or undefined. */
export function value(card, language, key) {
  const box = language === "shared" ? card?.shared : card?.languages?.[language];
  const found = box?.metrics?.[key];
  return Number.isFinite(found) ? found : undefined;
}
export function count(card, language, key) {
  const box = language === "shared" ? card?.shared : card?.languages?.[language];
  return box?.counts?.[key];
}

/** Delta of candidate against baseline: points for rates, a ratio for times. */
export function delta(candidate, baseline, language, key) {
  const a = value(candidate, language, key), b = value(baseline, language, key);
  if (a === undefined || b === undefined) return undefined;
  return isRelative(metricInfo(key)?.unit) ? (b ? a / b : undefined) : a - b;
}

export function formatValue(key, v) {
  if (v === undefined) return "n/a";
  const unit = metricInfo(key)?.unit;
  if (unit === "%") return v.toFixed(1) + "%";
  if (unit === "ms") return Math.round(v) + " ms";
  if (unit === "s" || unit === "sec") return v.toFixed(2) + " s";
  return v.toFixed(2);
}
export function formatDelta(key, d) {
  if (d === undefined) return "";
  const unit = metricInfo(key)?.unit;
  if (isRelative(unit)) { const pct = Math.round((d - 1) * 100); return (pct >= 0 ? "+" : "") + pct + "%"; }
  const digits = unit === "%" ? 1 : 2;
  return (d >= 0 ? "+" : "") + d.toFixed(digits) + (unit === "sec" ? " s" : "");
}

// The one-line summary per language.
export const LINE = [
  ["accept", "accept.alone"], ["ctx", "accept.afterWord"], ["FA", "fa.all"], ["reading", "accept.readingWord"],
  ["pages", "pages.word"], ["stalls", "stalls.word"], ["highlight", "highlight.creditFluent"], ["WER", "wer.fleurs"], ["p95", "latency.p95"],
];
export function summaryLine(card, baseline, language) {
  const parts = LINE.map(([name, key]) => {
    const v = value(card, language, key);
    if (v === undefined) return undefined;
    const d = baseline ? delta(card, baseline, language, key) : undefined;
    return `${name} ${formatValue(key, v)}${d === undefined ? "" : ` (${formatDelta(key, d)})`}`;
  }).filter(Boolean);
  return `${language} ${parts.join(" | ")}`;
}
export function sharedLine(card, baseline) {
  const v = value(card, "shared", "load.p95");
  if (v === undefined) return undefined;
  const d = baseline ? delta(card, baseline, "shared", "load.p95") : undefined;
  return `load p95 ${formatValue("load.p95", v)}${d === undefined ? "" : ` (${formatDelta("load.p95", d)})`} at 16 readers`;
}

/** Allowed rise of a rate, in points, given the denominator: max(points, cases / n). */
const allowance = (points, cases, n) => Math.max(points, n ? 100 * cases / n : points);

/**
 * PASS or FAIL for a candidate against a baseline. Returns { verdict, checks, gains, notes }.
 * A check is { language, key, rule, baseline, candidate, delta, ok }. A metric missing on either
 * side is listed as skipped, never failed (a corpus that could not be downloaded is not a regression).
 */
export function gate(candidate, baseline, thresholds = THRESHOLDS) {
  const t = { ...THRESHOLDS, ...thresholds };
  const checks = [], skipped = [];
  const languages = LANGUAGES.filter(language => candidate.languages?.[language] && baseline.languages?.[language]);
  const check = (language, key, rule, limit, test) => {
    const a = value(candidate, language, key), b = value(baseline, language, key);
    if (a === undefined && b === undefined) return;
    if (a === undefined || b === undefined) { skipped.push(`${language} ${key}`); return; }
    const d = delta(candidate, baseline, language, key);
    checks.push({ language, key, rule, limit: round(limit, 2), baseline: b, candidate: a, delta: round(d, 3), ok: test(d) });
  };
  for (const language of languages) {
    const n = key => count(baseline, language, key);
    // Safety first: false acceptance.
    check(language, "fa.all", `FA may rise at most ${t.faAll} point`, t.faAll, d => d <= t.faAll + 1e-9);
    for (const key of METRICS.filter(m => (m.key.startsWith("fa.") && m.key !== "fa.all") || m.key.startsWith("sliceFa.")).map(m => m.key)) {
      const limit = allowance(t.faType, t.faTypeCases, n(key));
      check(language, key, `FA type may rise at most ${round(limit)} points`, limit, d => d <= limit + 1e-9);
    }
    // No loss of acceptance.
    for (const key of ["accept.alone", "accept.afterWord"]) check(language, key, `may drop at most ${t.acceptDrop} point`, -t.acceptDrop, d => d >= -t.acceptDrop - 1e-9);
    for (const key of ["accept.readingWord", "accept.readingFluent"]) {
      const limit = allowance(t.readingDrop, t.readingDropWords, n(key));
      check(language, key, `may drop at most ${round(limit)} points`, -limit, d => d >= -limit - 1e-9);
    }
    for (const key of METRICS.filter(m => m.key.startsWith("slice.")).map(m => m.key)) {
      const limit = allowance(t.sliceDrop, t.sliceDropCases, n(key));
      check(language, key, `slice may drop at most ${round(limit)} points`, -limit, d => d >= -limit - 1e-9);
    }
    // Pages and stalls.
    for (const key of ["pages.word", "pages.fluent", "pages.afterSkip"]) {
      const limit = allowance(0, t.pagesDrop, n(key));
      check(language, key, `may lose at most ${t.pagesDrop} page`, -limit, d => d >= -limit - 1e-9);
    }
    for (const key of ["stalls.word", "stalls.fluent"]) check(language, key, `may rise at most ${t.stallsRise} per page`, t.stallsRise, d => d <= t.stallsRise + 1e-9);
    // Latency to highlight: the cursor must not fall further behind a reader.
    for (const key of ["highlight.creditWordP90", "highlight.creditFluentP90"]) check(language, key, `may rise at most ${t.highlightRise} s`, t.highlightRise, d => d <= t.highlightRise + 1e-9);
    // Latency and the base model.
    check(language, "latency.p95", `p95 may rise at most ${Math.round((t.latency - 1) * 100)} %`, t.latency, d => d <= t.latency + 1e-9);
    for (const key of ["wer.fleurs", "wer.ksc"]) check(language, key, `WER may rise at most ${t.werRise} point`, t.werRise, d => d <= t.werRise + 1e-9);
  }
  {
    const a = value(candidate, "shared", "load.p95"), b = value(baseline, "shared", "load.p95");
    if (a !== undefined && b !== undefined) checks.push({ language: "shared", key: "load.p95", rule: `p95 may rise at most ${Math.round((t.latency - 1) * 100)} %`,
      limit: t.latency, baseline: b, candidate: a, delta: round(a / b, 3), ok: a / b <= t.latency + 1e-9 });
    else skipped.push("shared load.p95");
  }
  // Something must get better: acceptance, connected reading, or (accuracy equal) speed.
  const mean = key => { const ds = languages.map(l => delta(candidate, baseline, l, key)).filter(d => d !== undefined); return ds.length ? ds.reduce((x, y) => x + y, 0) / ds.length : undefined; };
  const gains = { acceptAlone: round(mean("accept.alone"), 2), readingWord: round(mean("accept.readingWord"), 2),
    latencyRatios: Object.fromEntries(languages.map(l => [l, round(delta(candidate, baseline, l, "latency.p95"), 3)])) };
  const faster = languages.length && languages.every(l => { const r = delta(candidate, baseline, l, "latency.p95"); return r !== undefined && r <= t.gainLatency; });
  const gain = (gains.acceptAlone ?? -Infinity) >= t.gainAccept - 1e-9 || (gains.readingWord ?? -Infinity) >= t.gainReading - 1e-9 || faster;
  const failed = checks.filter(c => !c.ok);
  const notes = [];
  if (!gain) notes.push(`no gain: mean accept ${formatDelta("accept.alone", gains.acceptAlone ?? 0)} (needs +${t.gainAccept}), ` +
    `mean reading credit ${formatDelta("accept.readingWord", gains.readingWord ?? 0)} (needs +${t.gainReading}), p95 not below ${Math.round(t.gainLatency * 100)} % everywhere`);
  if (candidate.data?.audio && baseline.data?.audio && JSON.stringify(candidate.data.audio) !== JSON.stringify(baseline.data.audio))
    notes.push("the synthetic audio differs from the baseline's (Piper is not bit-identical between runs): compare with a control from the same run");
  return { verdict: failed.length || !gain ? "FAIL" : "PASS", failed, checks, skipped, gains, gain, notes };
}

export function gateReport(result, name = "candidate") {
  const lines = [`Gate for ${name}: **${result.verdict}**`, ""];
  if (result.failed.length) {
    lines.push("Failed checks:", "");
    for (const c of result.failed) lines.push(`- ${c.language} ${metricInfo(c.key)?.label ?? c.key}: ${formatValue(c.key, c.baseline)} -> ${formatValue(c.key, c.candidate)} (${formatDelta(c.key, c.delta)}), ${c.rule}`);
    lines.push("");
  }
  lines.push(result.gain ? "Gain: yes" : "Gain: no", ...result.notes.map(note => `- ${note}`));
  lines.push("", `Mean accept change ${formatDelta("accept.alone", result.gains.acceptAlone ?? 0)}, mean word-by-word reading credit change ${formatDelta("accept.readingWord", result.gains.readingWord ?? 0)}, ` +
    `p95 ratio ${Object.entries(result.gains.latencyRatios).map(([l, r]) => `${l} ${r ?? "n/a"}`).join(", ")}.`);
  if (result.skipped.length) lines.push("", `Not measured on both sides (skipped): ${result.skipped.join(", ")}.`);
  return lines.join("\n");
}

/** latest.md: the summary lines and the full tables, with deltas against the baseline. */
export function markdown(card, baseline, { title = "ASR scorecard", gateResult } = {}) {
  const languages = LANGUAGES.filter(language => card.languages?.[language]);
  const lines = [`# ${title}`, "",
    `${card.date} · ${card.label ?? "production"} · commit ${card.commit ?? "?"}${baseline ? ` · deltas against ${baseline.label ?? "baseline"} (${baseline.date})` : ""}`, "",
    `Config: ${Object.entries(card.env ?? {}).map(([k, v]) => `${k}=${v}`).join(" ") || "production defaults"}`, "", "```"];
  for (const language of languages) lines.push(summaryLine(card, baseline, language));
  const shared = sharedLine(card, baseline);
  if (shared) lines.push(shared);
  lines.push("```", "");
  if (gateResult) lines.push(gateReport(gateResult, card.label), "");
  const table = (title, keys) => {
    lines.push(`## ${title}`, "", `| Metric | ${languages.join(" | ")} |`, `| --- | ${languages.map(() => "---").join(" | ")} |`);
    for (const key of keys) {
      const cells = languages.map(language => {
        const v = value(card, language, key);
        if (v === undefined) return "–";
        const d = baseline ? delta(card, baseline, language, key) : undefined;
        const n = count(card, language, key);
        return `${formatValue(key, v)}${d === undefined ? "" : ` (${formatDelta(key, d)})`}${n ? ` <sub>n=${n}</sub>` : ""}`;
      });
      if (cells.every(cell => cell === "–")) continue;
      lines.push(`| ${metricInfo(key).label} | ${cells.join(" | ")} |`);
    }
    lines.push("");
  };
  table("1. Word acceptance", ["accept.alone", "accept.afterWord", "accept.readingWord", "accept.readingFluent", "abstain.alone"]);
  table("2. False acceptance by type", METRICS.filter(m => m.key.startsWith("fa.")).map(m => m.key));
  table("3. Pages, stalls, drift", ["pages.word", "pages.fluent", "pages.cleanWord", "pages.afterSkip", "stalls.word", "stalls.fluent", "drift.word", "drift.fluent", "drift.ahead", "lag.word"]);
  table("4. Free transcription (base model)", ["wer.fleurs", "cer.fleurs", "wer.ksc", "cer.ksc"]);
  table("5. Latency", ["latency.p50", "latency.p95", "highlight.creditWord", "highlight.creditWordP90", "highlight.creditFluent", "highlight.creditFluentP90", "highlight.focusWord", "highlight.focusFluent"]);
  if (shared) lines.push(`Load test: p50 ${formatValue("load.p50", value(card, "shared", "load.p50"))}, p95 ${formatValue("load.p95", value(card, "shared", "load.p95"))} (16 readers, kk, 4 decodes x 1 thread).`, "");
  table("6. Robustness slices", METRICS.filter(m => m.key.startsWith("slice")).map(m => m.key));
  if (card.notes?.length) lines.push("## Notes", "", ...card.notes.map(note => `- ${note}`), "");
  lines.push("Definitions, data and thresholds: `speech/evaluation/SCORECARD.md`.");
  return lines.join("\n") + "\n";
}
