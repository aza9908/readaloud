import type { CursorAuditor } from "./cursorAuditor";

/**
 * A page has one visible word. Hypotheses may be revised in either direction,
 * but only a deliberate navigation action can move this marker backwards.
 * Time is monotonic milliseconds. The caller supplies the newest target,
 * not a FIFO of stale partial results. No evidence means no further steps.
 */
export class ReadingMotion {
  constructor(private readonly audit?: CursorAuditor) {}
  private last = -Infinity;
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
  }

  aim(candidate: number, verified: number, length: number) {
    // The last word stays lit until the verified reader finishes the page.
    this.goal = Math.max(verified, Math.min(candidate, length - 1));
  }

  step(nowMs: number, intervalMs = 60) {
    // No delay for an isolated step. Space out bursts, including after a
    // suspended tab or a dropped frame. Never jump across a line of text.
    const next = this.next;
    if (next <= this.goal && nowMs - this.last >= Math.max(60, intervalMs)) {
      if (this.audit && !this.audit.allowPaint(next, nowMs)) return this.position;
      this.last = nowMs;
      this.position = next;
    }
    return this.position;
  }
}
