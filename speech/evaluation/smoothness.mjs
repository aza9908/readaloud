// How smoothly the visible reading marker moves (owner, 17 Dec 2026: «быстрый курсор до предела, но
// беглый и плавный от слова к слову»). Shared by cursor-latency.mjs and predictive-replay.mjs.
//
// The painted marker is not ReadingFocus itself: useSpeechReader aims ReadingMotion at
// `focus.motionTarget` and steps it on animation frames (`motion.step(now, focus.stepInterval(i))`).
// VisibleMarker replays exactly that on the harness clock (16.7 ms frames between microphone blocks),
// so the numbers are those of the screen.
//
// Per page (words other than the last, whose end is known):
//   teleports  moves that pass more than one word in one frame (share of moves)
//   bursts     3+ words passed within 150 ms right after the marker stood still for 700 ms or more
//   stalls     the marker stood still 1 s or more while the voice went on (a word ended meanwhile
//              beyond the marker), per page
//   jitter     per pair of consecutive words: (marker interval) / (voice interval) between their
//              passes and their ends; p50, p90, and unevenness = p90 of |ln ratio| (0 = perfectly even)
import { ReadingMotion } from "../../src/lib/readingMotion.ts";

const FRAME = 1000 / 60;

export class VisibleMarker {
  constructor(page, focus, cursor) {
    this.page = page; this.focus = focus; this.cursor = cursor;
    this.motion = new ReadingMotion(focus.auditor);
    this.motion.reset(0, page);
    this.clock = 0;          // ms of the last animation frame
    this.log = [[0, 0]];     // [seconds, index] on every change
  }
  /** After any focus change (the hook calls aimFocus(focus.motionTarget)). */
  aim(nowSeconds) {
    const aim = process.env.MARKER_AIM;
    const base = this.focus.motionTarget ?? this.focus.focus;
    const target = aim === "focus" ? this.focus.focus : aim === "ahead" ? Math.max(base, this.focus.aheadOf ?? 0) :
      aim === "supported" ? Math.max(base, this.focus.supported ?? 0) : base;
    this.motion.aim(target, this.cursor.cursor, this.page.length);
    this.frame(nowSeconds);
  }
  /** Animation frames up to this time. */
  frame(nowSeconds) {
    const now = nowSeconds * 1000;
    if (this.clock < now - 4 * FRAME) this.clock = now - 4 * FRAME;
    while (this.clock + FRAME <= now + 1e-6) {
      this.clock += FRAME;
      if (!this.motion.pending) continue;
      const before = this.motion.index;
      const index = this.motion.step(this.clock, process.env.MARKER_STEP ? Number(process.env.MARKER_STEP) : this.focus.stepInterval?.(before) ?? 60);
      if (index !== before) this.log.push([this.clock / 1000, index]);
    }
    if (!this.motion.pending) this.clock = Math.max(this.clock, now - FRAME);
  }
  /** A settled cursor (page turn, final): the marker never stands behind the verified cursor. */
  get index() { return this.motion.index; }
}

const quantile = (values, q) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;

/** Smoothness of one recording from its marker log and the true word ends. */
export function smoothness(log, page, truth, seconds) {
  const isWord = word => /[\p{L}\p{M}\p{N}]/u.test(word ?? "");
  const words = page.map((word, i) => isWord(word) ? i : -1).filter(i => i >= 0);
  const passAt = [];
  let moves = 0, teleports = 0, bursts = 0, stalls = 0;
  let lastMove = 0, from = 0;
  for (let k = 1; k < log.length; k++) {
    const [time, index] = log[k];
    if (index <= from) { from = index; continue; }
    const passed = words.filter(w => w >= from && w < index).length;
    moves++;
    if (passed > 1) teleports++;
    for (const w of words) if (w >= from && w < index && passAt[w] === undefined) passAt[w] = time;
    from = index;
    lastMove = time;
  }
  // Bursts: after a still period of 700 ms+, 3 words passed within 150 ms.
  const times = log.slice(1).map(([t]) => t);
  for (let k = 0; k < times.length; k++) {
    const still = k ? times[k] - times[k - 1] : times[0];
    if (still < 0.7) continue;
    let count = 0;
    for (let j = k; j < log.length - 1 && log[j + 1][0] - times[k] <= 0.15 + 1e-9; j++) {
      count += words.filter(w => w >= log[j][1] && w < log[j + 1][1]).length;
    }
    if (count >= 3) bursts++;
  }
  // Stalls: still for 1 s+ while some word beyond the marker ended inside that time.
  const changes = [...log.map(([t, i]) => [t, i]), [seconds + 2.5, -1]];
  for (let k = 0; k + 1 < changes.length; k++) {
    const [t0, index] = changes[k], t1 = changes[k + 1][0];
    if (t1 - t0 < 1 || index >= page.length - 1) continue;
    if (truth.some((end, w) => end != null && w >= index && w < page.length - 1 && end > t0 + 0.2 && end < t1)) stalls++;
  }
  const ratios = [];
  for (let k = 0; k + 1 < words.length; k++) {
    const a = words[k], b = words[k + 1];
    if (b >= page.length - 1) break;
    const voice = truth[b] - truth[a], marker = passAt[b] - passAt[a];
    if (!(voice > 0.04) || !Number.isFinite(marker)) continue;
    ratios.push(Math.max(marker, 0.001) / voice);
  }
  // Ahead of the voice: the marker passed a word more than 0.2 s before the word ended (never taken back).
  let early = 0, timed = 0;
  for (const w of words) {
    if (w >= page.length - 1 || truth[w] == null) continue;
    timed++;
    if (passAt[w] !== undefined && passAt[w] < truth[w] - 0.2) early++;
  }
  return { moves, teleports, bursts, stalls, ratios, passAt, early, timed };
}

/** Totals over a set. */
export function summarize(runs) {
  let moves = 0, teleports = 0, bursts = 0, stalls = 0, early = 0, timed = 0;
  const ratios = [];
  for (const run of runs) { early += run.early; timed += run.timed; moves += run.moves; teleports += run.teleports; bursts += run.bursts; stalls += run.stalls; ratios.push(...run.ratios); }
  const pages = Math.max(1, runs.length);
  const uneven = ratios.map(r => Math.abs(Math.log(r)));
  return {
    teleports: (100 * teleports / Math.max(1, moves)).toFixed(1) + "%", markerEarly: (100 * early / Math.max(1, timed)).toFixed(1) + "%",
    burstsPerPage: +(bursts / pages).toFixed(2), stallsPerPage: +(stalls / pages).toFixed(2),
    jitterP50: +quantile(ratios, .5).toFixed(2), jitterP90: +quantile(ratios, .9).toFixed(2),
    unevenP90: +quantile(uneven, .9).toFixed(2),
  };
}
