import { foldDots } from "./verifiedReading";

function clean(token: string) {
  const word = token.normalize("NFC").toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return /^[а-яё]+$/u.test(word) ? foldDots(word) : "";
}

/**
 * Recover the visible position when a decoder keeps rewriting an earlier
 * word in a continuous Russian phrase. The two decoders have independent
 * utterance boundaries. Never feed a match back as a prediction anchor,
 * a verified word, a retry or a reason to finish the page.
 */
export class RussianFlow {
  private readonly words: string[];
  private origin = 0;
  private anchor = 0;
  private liveAt = -Infinity;
  private live = 0;
  private timedAt = -Infinity;
  private timed = 0;

  constructor(page: readonly string[]) { this.words = page.map(clean); }

  reset(cursor: number) {
    this.origin = cursor;
    this.liveAt = -Infinity;
    this.cancel(cursor);
  }

  cancel(cursor?: number) {
    if (cursor !== undefined) this.anchor = cursor;
    this.live = this.timed = 0;
    this.timedAt = -Infinity;
  }

  target(now: number) {
    return Math.max(now - this.liveAt <= 0.44 ? this.live : 0, now - this.timedAt <= 0.42 ? this.timed : 0);
  }

  // The primary decoder supplies only the uncommitted, time-aligned tail.
  // A revised hypothesis always replaces any unpainted steps from that source.
  align(spoken: string[], now: number, cursor: number, supported: number) {
    this.timedAt = now;
    this.timed = spoken.length >= 2
      ? this.locate(spoken.map(clean), cursor, supported, cursor, true) : 0;
    this.anchor = Math.max(this.anchor, this.timed);
  }

  // Stream partials, in contrast, are cumulative from a fixed origin.
  observe(text: string, final: boolean, seconds: number, cursor: number, supported: number, voiced: boolean) {
    if (!Number.isFinite(seconds) || seconds <= this.liveAt) return;
    this.liveAt = seconds;
    this.live = 0;
    if (voiced && text.trim()) {
      const tokens = text.trim().split(/\s+/u).map(clean);
      this.live = this.locate(tokens, cursor, supported, this.origin, false);
      // A decoder can complete the spelling on an early vowel. When
      // rejoining a partial, wait for the next sound on long words.
      if (!final && this.live > cursor && this.live > supported &&
          tokens[tokens.length - 1] === this.words[this.live - 1] &&
          (this.words[this.live - 1].match(/[аеёиоуыэюя]/gu)?.length ?? 0) >= 3) this.live--;
      this.anchor = Math.max(this.anchor, this.live);
    }
    if (final) this.origin = this.anchor = Math.max(this.anchor, cursor);
  }

  private locate(tokens: string[], cursor: number, supported: number, origin: number, timed: boolean) {
    const page = this.words;
    const at = Math.max(cursor, supported, this.anchor);
    // Ignore at most one unstable trailing token. There can be no hole
    // within the literal run. Include recent words behind the cursor to
    // detect ambiguous refrains. A tie always waits for more speech.
    for (let drop = 0; drop <= 1; drop++) {
      const stop = tokens.length - drop;
      let best = 0, result = 0;
      const last = Math.min(page.length, at + 14, origin + stop + 2);
      for (let end = Math.max(2, cursor - 4); end <= last; end++) {
        let count = 0, letters = 0;
        while (count < Math.min(5, stop, end)) {
          const token = tokens[stop - count - 1];
          if (!token || token !== page[end - count - 1]) break;
          letters += token.length;
          count++;
        }
        if (count < 2 || letters < 6 || page[end - 1] === page[end - 2]) continue;
        const gap = end - count - at;
        if (gap > 0) {
          // If the decoder merged earlier words, require a longer phrase
          // and a three-word anchor. A lone missing word is not a match.
          if (letters < 7 || (gap > 5 && count < 3 && letters < 10)) continue;
          if (end > origin + stop && (count < 3 || stop < 5)) continue;
        }
        if (count < best) continue;
        if (count === best) result = 0;
        else { best = count; result = end; }
      }
      if (!best) continue;
      if (!result) return 0;
      // A repeated line can also occur outside the reachable window. It
      // must not identify the current position until a unique word arrives.
      const first = result - best;
      for (let i = page.indexOf(page[first]); i >= 0; i = page.indexOf(page[first], i + 1)) {
        if (i === first) continue;
        let same = 1;
        while (same < best && page[i + same] === page[first + same]) same++;
        if (same === best) return 0;
      }
      // A clipped final preposition in a timed window can be just one frame.
      if (!drop && timed && page[result - 1].length <= 2) result--;
      return result > cursor ? Math.min(result, page.length - 1) : 0;
    }
    return 0;
  }
}
