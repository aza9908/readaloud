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

  get index() { return this.position; }
  get pending() { return this.goal > this.position; }

  reset(index: number) {
    this.audit?.resetDisplay(index);
    this.position = this.goal = index;
    this.last = -Infinity;
  }

  aim(candidate: number, verified: number, length: number) {
    // The last word stays lit until the verified reader finishes the page.
    this.goal = Math.max(verified, Math.min(candidate, length - 1));
  }

  step(nowMs: number, intervalMs = 60) {
    const debt = this.goal - this.position;
    // No delay for an isolated step. Space out bursts, including after a
    // suspended tab or a dropped frame. Never jump across a line of text.
    if (debt > 0 && nowMs - this.last >= Math.max(60, intervalMs)) {
      if (this.audit && !this.audit.allowPaint(this.position + 1, nowMs)) return this.position;
      this.last = nowMs;
      this.position++;
    }
    return this.position;
  }
}
