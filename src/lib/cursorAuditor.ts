/**
 * One local guard per reader. Times are seconds of microphone audio.
 * No text, audio, identity, storage or network calls. A fault can veto a
 * prediction or request a fresh hint, never mint a word or skip a page.
 */
export class CursorAuditor {
  private frameAt = -Infinity;
  private voice = new Float64Array(96).fill(-Infinity);
  private slot = 0;
  private previousZcr = 0;
  private previousDb = -100;
  private active = 0;
  private lastVerified = 0;
  private stalled = false;
  private lastDisplay = 0;
  private nextWords: readonly number[] = [];
  private lastPaintAt = -Infinity;
  private recentChange = -Infinity;
  private verifiedEnd = 0;
  private fastAfter = Infinity;
  /** Only the middle of a long, already verified run can use a shorter interval.
   * Count lexical steps, not token indices. Never accelerate an ASR prediction,
   * the first step of the run or entry into the word the reader is still on. */
  verifiedThrough(index: number) {
    if (index === this.verifiedEnd) return;
    if (index < this.verifiedEnd || this.lastDisplay >= this.verifiedEnd) this.fastAfter = Infinity;
    this.verifiedEnd = index;
    if (this.fastAfter !== Infinity || index - this.lastDisplay < 7) return;
    let at = this.lastDisplay;
    for (let i = 0; i < 7; i++) {
      at = this.nextWords[at] ?? at + 1;
      if (at > index) return;
    }
    this.fastAfter = this.nextWords[this.lastDisplay] ?? this.lastDisplay + 1;
  }
  get catchingUp() {
    return this.fastAfter < this.verifiedEnd && this.lastDisplay < this.verifiedEnd;
  }
  /** 48 ms fits the existing 48 ms glide and three frames at 60 Hz, allowing
   * for frame timestamp jitter. The independent veto uses the same floor. */
  get minPaintGapMs() {
    const next = this.nextWords[this.lastDisplay] ?? this.lastDisplay + 1;
    return this.lastDisplay >= this.fastAfter && next < this.verifiedEnd ? 48 : 59.99;
  }
  private counters = { silentHints: 0, stalls: 0, invalidMoves: 0, earlyPaints: 0, lateHints: 0 };
  get counts() { return { ...this.counters }; }
  reset(index: number) {
    this.frameAt = this.recentChange = -Infinity;
    this.voice.fill(-Infinity);
    this.slot = 0;
    this.previousZcr = 0;
    this.previousDb = -100;
    this.lastVerified = index;
    this.active = 0;
    this.stalled = false;
  }
  frame(db: number, share: number, at: number, verified: number, zcr = 0) {
    const dt = Math.max(0, Math.min(.02, at - this.frameAt));
    this.frameAt = at;
    if (Math.abs(db - this.previousDb) > 1.5 || Math.abs(zcr - this.previousZcr) > .04) this.recentChange = at;
    this.previousZcr = zcr;
    this.previousDb = db;
    if (verified !== this.lastVerified) {
      this.lastVerified = verified;
      this.active = 0;
      this.stalled = false;
    }
    if (db > -76 && share > .1 && at - this.recentChange < .24) {
      this.voice[this.slot++ % this.voice.length] = at;
      this.active += dt;
    }
    if (this.active > 2.4 && !this.stalled) {
      this.stalled = true;
      this.counters.stalls++;
    }
  }
  get needsRecovery() { return this.stalled; }
  allowHint(at: number, now: number, voiced: boolean) {
    if (!Number.isFinite(at) || at < now - .45 || (Number.isFinite(this.frameAt) && at > this.frameAt + .05)) {
      this.counters.lateHints++;
      return false;
    }
    if (Number.isFinite(this.frameAt) &&
        !this.voice.some(time => time <= at + .001 && time >= at - (voiced ? .65 : .32))) {
      this.counters.silentHints++;
      return false;
    }
    return true;
  }
  resetDisplay(index: number, nextWords: readonly number[] = []) {
    this.fastAfter = Infinity;
    this.verifiedEnd = index;
    this.nextWords = nextWords;
    this.lastDisplay = index;
    this.lastPaintAt = -Infinity;
  }
  /** Called once per visible move, including a burst after tab suspension. */
  allowPaint(index: number, nowMs: number) {
    if (index === this.lastDisplay) return true;
    const next = this.nextWords[this.lastDisplay] ?? this.lastDisplay + 1;
    if (index !== next || !Number.isFinite(nowMs)) {
      this.counters.invalidMoves++;
      return false;
    }
    if (nowMs - this.lastPaintAt < this.minPaintGapMs) {
      this.counters.earlyPaints++;
      return false;
    }
    this.lastDisplay = index;
    this.lastPaintAt = nowMs;
    return true;
  }
}
