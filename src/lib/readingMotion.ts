import type { CursorAuditor } from "./cursorAuditor";

/**
 * A page has one visible word. Hypotheses may be revised in either direction,
 * but only a deliberate navigation action can move this marker backwards.
 * Time is monotonic milliseconds. The caller supplies the newest target,
 * not a FIFO of stale partial results. No evidence means no further steps.
 */
export class ReadingMotion {
  /**
   * Pacing of the painted marker (owner, 17 Dec 2026: as fast as possible, but fluent from word to
   * word). Numbers so the harnesses can score variants (speech/evaluation/smoothness.mjs):
   *  - glide 1: the pacing below; 0 = the release rule (one word per frame, at least 60 ms apart).
   *  - easeAfter: ms the marker stood still before a run of steps counts as a release after a stall;
   *    the next steps are then at least `ease` ms apart (first step at once), so a backlog never
   *    flashes past as a burst.
   *  - catchUp: a backlog of several words is spread so that it is caught up within this many ms,
   *    never faster than minStep per word (a long backlog was 60 ms a word, 8 words took 480 ms).
   */
  static tuning = { glide: 1, easeAfter: 700, ease: [90, 80], catchUp: 350, minStep: 45 };
  constructor(private readonly audit?: CursorAuditor) {}
  private last = -Infinity;
  private eased = Infinity;
  private planned = 0;
  private goal = 0;
  private position = 0;
  private nextWords: readonly number[] = [];

  lastWord = 0;
  get index() { return this.position; }
  private get next() { return this.nextWords[this.position] ?? this.position + 1; }
  get pending() { return this.next <= this.goal; }

  reset(index: number, words?: readonly string[]) {
    if (words) {
      // Page indices include standalone dashes, quotes, etc. They never
      // consume a frame of their own. Keep all word and bookmark indices
      // unchanged, and give the auditor only the numeric successor table.
      const nextWords = new Array<number>(words.length);
      let next = words.length;
      this.lastWord = 0;
      for (let i = words.length - 1; i >= 0; i--) {
        nextWords[i] = next;
        if (/[\p{L}\p{M}\p{N}]/u.test(words[i].normalize("NFKC"))) {
          if (next === words.length) this.lastWord = i;
          next = i;
        }
      }
      this.nextWords = nextWords;
    }
    this.audit?.resetDisplay(index, this.nextWords);
    this.position = this.goal = index;
    this.last = -Infinity;
    this.eased = Infinity;
    this.planned = 0;
  }

  /** Words (not dashes or quotes) between the marker and its goal. */
  private backlog() {
    let count = 0;
    for (let at = this.position; at < this.goal && count < 64; at = this.nextWords[at] ?? at + 1) count++;
    return count;
  }

  /** The least time since the last step before the next one, for this backlog. */
  private spacing(nowMs: number, intervalMs: number) {
    const base = Math.max(60, intervalMs);
    const tuning = ReadingMotion.tuning;
    if (!tuning.glide) return base;
    let need = this.planned ? Math.max(tuning.minStep, Math.min(base, this.planned)) : base;
    // A release after a stall: ease out over the first steps.
    if (this.eased < tuning.ease.length) need = Math.max(need, tuning.ease[this.eased]);
    return need;
  }

  aim(candidate: number, verified: number, length: number) {
    // The last word stays lit until the verified reader finishes the page.
    const goal = Math.max(verified, Math.min(candidate, length - 1));
    const grew = goal > this.goal;
    this.goal = goal;
    // A new backlog gets one spacing for the whole catch-up (not recomputed as it shrinks).
    if (grew) { const backlog = this.backlog(); this.planned = backlog >= 2 ? ReadingMotion.tuning.catchUp / backlog : 0; }
  }

  step(nowMs: number, intervalMs = 60) {
    // No delay for an isolated step. Space out bursts, including after a
    // suspended tab or a dropped frame. Never jump across a line of text.
    const next = this.next;
    if (next > this.goal) return this.position;
    const still = nowMs - this.last;
    // After a long stand the first step goes at once and starts the ease.
    if (still >= ReadingMotion.tuning.easeAfter) this.eased = -1;
    if (still >= (this.eased < 0 ? 0 : this.spacing(nowMs, intervalMs))) {
      if (this.audit && !this.audit.allowPaint(next, nowMs)) return this.position;
      this.last = nowMs;
      this.position = next;
      if (this.eased < ReadingMotion.tuning.ease.length) this.eased++;
    }
    return this.position;
  }
}
