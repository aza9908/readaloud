/**
 * Optional on-device timing for continuous RU/EN reading. No transcript, credit,
 * scoring or audio is stored here. The trees estimate whether the sound already
 * received covers the next word on the known page. See speech/evaluation.
 */
import type { Language } from "./types";
import type { Nucleus } from "./syllableTracker";
import weights from "./wordBoundary.json";

export type HighlightMode = "off" | "steady" | "fast";

type Tree = number[][];
export type TimingModel = [number, Tree[]];
const model = weights as TimingModel;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Leaves contain one logit. A split contains feature, threshold, left, right. */
function logit(features: number[], [bias, trees]: TimingModel) {
  let sum = bias;
  for (const tree of trees) {
    let node = tree[0];
    while (node.length > 1) node = tree[Math.fround(features[node[0]]) <= node[1] ? node[2] : node[3]];
    sum += node[0];
  }
  return sum;
}

interface Word { letters: number; syllables: number; weight: number; stop: number }
interface Frame { t: number; db: number; speech: boolean; vowel: boolean; zcr: number; share: number }

/** History is bounded to 3.2 s of scalar levels and eight recent pace estimates. */
export class WordBoundary {
  private readonly page: Word[];
  private readonly en: boolean;
  private frames: Frame[] = [];
  private readonly weights = [0];
  private startIndex = 0;
  private speechFrames = 0;
  private lastVoice = -Infinity;
  private quietAt = -Infinity;
  private slowdown = 0;
  private loud = -100;
  private floor = NaN;
  private peaks: number[] = [];
  private intervals: number[] = [];
  private pace = 0;
  private previous = 0;
  private stamp = 0;
  private initial = true;
  private origin = 0;
  private anchorIndex = 0;
  private anchorTime = 0;
  private silence = 0;
  private hasSpeech = false;
  private pauses: number[] = [];
  // An ASR phrase boundary can reset the decoder several times during
  // one microphone session. Keep the reader's recent rhythm across those
  // boundaries, but never carry it to a new page, capture or seek.
  private shortBreaks: number[] = [];
  private changedAt = -Infinity;
  private proposed = 0;
  private proposedAt = -Infinity;
  private proposedPeak = -Infinity;
  private movedAt = -Infinity;
  private leadAt = -Infinity;
  private leadFrom = 0;
  private lastPeak = -Infinity;
  private restartAt = -Infinity;
  private lead = 0;
  private textureAt = -Infinity;
  private leadPeak = -Infinity;

  constructor(words: readonly string[], language: Language, syllables: number[],
    readonly fast: boolean, private readonly ensemble: TimingModel = model) {
    this.en = language === "en";
    this.page = words.map((word, i) => {
      const letters = word.replace(/[^\p{L}\p{N}]/gu, "").length;
      const count = syllables[i];
      const weight = letters * 0.7 + count * 1.3 + (letters ? 0.7 : 0);
      this.weights.push(this.weights[i] + weight);
      return { letters, syllables: count, weight,
        stop: /[.!?…]/u.test(word) ? 2 : /[,;:]/u.test(word) ? 1 : 0 };
    });
    this.reset(0, 0);
  }

  reset(index: number, time: number, keepRhythm = false) {
    if (!keepRhythm) this.shortBreaks = [];
    this.changedAt = this.proposedAt = this.proposedPeak = -Infinity;
    this.proposed = index;
    this.startIndex = index;
    this.restartAt = -Infinity;
    this.speechFrames = this.slowdown = 0;
    this.lastVoice = this.quietAt = -Infinity;
    this.frames = [];
    this.peaks = [];
    this.intervals = [];
    this.loud = -100;
    this.floor = NaN;
    this.pace = this.en ? 0.052 : 0.056;
    this.pauses = [];
    this.hasSpeech = false;
    this.silence = 0;
    this.lead = 0;
    this.textureAt = this.leadPeak = this.movedAt = this.leadAt = this.lastPeak = -Infinity;
    this.begin(index, time);
  }

  private begin(index: number, time: number) {
    this.initial = true;
    this.previous = this.anchorIndex = this.origin = index;
    this.stamp = this.anchorTime = time;
  }

  /** A final can arrive during the next phrase. Only carry evidence from that
   * later audio if the previous anchor itself has actually been verified. */
  settle(index: number, time: number, now: number) {
    if (this.leadFrom > index || this.lastPeak <= time || this.leadAt <= time || now - this.leadAt > 1) this.lead = 0;
    this.begin(index, time);
  }

  frame(db: number, zcr: number, share: number, t: number) {
    if (!Number.isFinite(db + zcr + share + t) || t < 0 ||
        (this.frames.length && t <= this.frames[this.frames.length - 1].t)) return;
    if (!Number.isFinite(this.floor) || db < this.floor) this.floor = db;
    else this.floor += 0.03;
    this.loud = Math.max(db, this.loud - 0.05);
    const speech = db > Math.max(this.floor + 8, this.loud - 25, -73);
    // An envelope alone cannot distinguish humming or repeated open vowels
    // from words. Also require a recent change in the spectrum of active speech.
    if (speech && (zcr >= 0.09 || share < 0.27)) this.textureAt = t;
    if (speech) {
      const prev = this.frames[this.frames.length - 1];
      if (prev?.speech && (Math.abs(zcr - prev.zcr) >= 0.04 || Math.abs(share - prev.share) >= 0.1)) {
        this.changedAt = t;
      }
      this.speechFrames++;
      this.lastVoice = t;
    } else if (t - this.lastVoice >= 0.12) {
      // Reopening the mic or a consonant alone must not spend an old peak.
      this.quietAt = t;
    }
    this.frames.push({ db, t, speech, zcr, share, vowel: speech && zcr < 0.32 && share > 0.18 });
    if (this.frames.length > 320) this.frames.shift();

    // Repeated short gaps suggest a reader sounding words out one by one.
    // Long pauses delimit phrases. Neither silence nor a timer is a word.
    if (db > Math.max(-71, this.loud - 32)) {
      if (this.hasSpeech && this.silence >= 18 && this.lastPeak > this.anchorTime) this.restartAt = t;
      if (this.hasSpeech && this.silence >= 6 && this.silence <= 23) this.pauses.push(t - (this.silence + 1) / 100);
      if (this.hasSpeech && this.silence >= 5 && this.silence <= 25) this.shortBreaks.push(t);
      this.hasSpeech = true;
      this.silence = 0;
    } else this.silence++;
    while (this.shortBreaks.length && this.shortBreaks[0] <= t - 6) this.shortBreaks.shift();
    while (this.pauses.length && this.pauses[0] <= t - 5) this.pauses.shift();
  }

  /** A repeated ASR token is useful only after a fresh, separate voice
   * segment. A timestamp, a pause or a recycled peak alone is insufficient. */
  retryEnded(since: number, token: number, now: number, pair: boolean) {
    if (pair) {
      if (this.restartAt < since + 0.3) return false;
      since = this.restartAt;
    }
    return token >= since + 0.16 && token >= this.lastVoice - 0.55 && token <= this.lastVoice + 0.32 &&
      this.lastPeak > since && this.changedAt > since && this.silence >= 12 &&
      now - this.lastVoice >= 0.12 && now - this.lastVoice <= 0.6;
  }

  /** Timed ASR results can still arrive in a pause. Suppress only the
   * unconfirmed part until a new syllable, not just a higher level, arrives. */
  waitingForVoice(now: number, target: number) {
    return this.frames.length > 0 && target > this.anchorIndex &&
      (this.silence >= 8 || now - this.lastVoice > 0.11 ||
        (this.quietAt > this.anchorTime && this.lastPeak <= this.quietAt));
  }

  /** When the input is only a tone or a prolonged vowel, wait for
   * recognizer agreement. Readers without microphone frames are unaffected. */
  hasSpeechVariation(now: number) {
    return !this.frames.length || now - this.textureAt <= 0.85;
  }

  continuous(now: number) {
    return this.shortBreaks.length < 7 && now - this.changedAt <= 0.75;
  }

  // Rejoining a phrase requires several recent syllables and speech
  // texture. A stationary sound or an ASR correction during silence fails.
  flowing(now: number) {
    return this.continuous(now) && this.hasSpeechVariation(now) && now - this.lastVoice <= 0.4 &&
      this.peaks.length >= 2 && now - this.peaks[this.peaks.length - 2] <= 1.4;
  }

  // Count time since the last painted word, not since the server replied.
  // A short particle is particularly easy to mistake for the preceding vowel.
  projectionInterval(index: number) {
    const word = this.page[index];
    if (word?.letters <= 3) return 260;
    return word?.syllables >= 3 ? 140 : 120;
  }

  /** A partial spelling is still being spoken. Wait for actual audio after
   * its last token, even if the old acoustic prediction was very strong. */
  afterFragment(end: number, now: number) {
    return now - end > 0.08 && this.lastVoice > end;
  }

  /**
   * Both the syllable counter and the trees pass through this one gate.
   * Repeated breaks and a stationary spectrum disable both. Never queue a
   * second estimate off the same rapid update. Text can still catch up.
   */
  proposal(goal: number, heard: number, supported: number, now: number) {
    if (goal <= heard) return goal;
    if (now - this.changedAt > 0.75 || !this.hasSpeechVariation(now)) return heard;
    if (this.shortBreaks.length >= 7 || this.waitingForVoice(now, goal)) return Math.max(heard, supported);
    const base = Math.max(this.proposed, supported, heard);
    if (goal > base) {
      // A new timed Russian prefix can take its first step immediately.
      // A second projection always needs another distinct syllable.
      const consecutive = base > supported;
      const quick = this.en ? this.fast : this.page[base]?.letters > 3;
      const paced = consecutive || this.en || !quick;
      if (paced && now - this.proposedAt < (quick ? 0.12 : 0.16)) return base;
      if (consecutive && this.lastPeak <= this.proposedPeak) return base;
      goal = base + 1;
      this.proposedPeak = this.lastPeak;
    }
    if (goal > this.proposed) {
      this.proposed = goal;
      this.proposedAt = now;
    }
    return goal;
  }

  nucleus(n: Nucleus) {
    if (!Number.isFinite(n.peak) || n.peak <= this.lastPeak) return;
    this.lastPeak = n.peak;
    this.peaks.push(n.peak);
    if (this.peaks.length > 48) this.peaks.shift();
  }

  private get secondsPerUnit() { return this.en ? 0.032 : 0.036; }

  /** Time per spelling/syllable unit from forward-only acoustic anchors.
   * Ignore the first window (unknown leading silence), retries and long holds. */
  anchor(index: number, time: number) {
    if (index > this.previous && time > this.stamp && this.previous > this.origin) {
      let weight = 0;
      for (let k = this.previous; k < index; k++) weight += this.page[k]?.weight ?? 0;
      const dt = time - this.stamp;
      const unit = dt / weight;
      if (unit > 0.017 && unit < 0.23 && dt < 2.4) {
        this.intervals.push(unit);
        if (this.intervals.length > 8) this.intervals.shift();
        this.pace = [...this.intervals].sort((a, b) => a - b)[this.intervals.length >> 1];
      }
    }
    if (index >= this.previous) { this.stamp = time; this.previous = index; }
    this.anchorIndex = index;
    this.anchorTime = time;
    this.initial = false;
    // The decoder may be several words behind. Count speech up to its audio
    // timestamp only. Ramp in the child's pace over the first few words.
    const weight = this.weights[index] - this.weights[this.startIndex];
    if (weight > 0 && this.frames.length && time >= this.frames[0].t) {
      let active = this.speechFrames;
      for (let i = this.frames.length - 1; i >= 0 && this.frames[i].t > time; --i) {
        if (this.frames[i].speech) active--;
      }
      this.slowdown = Math.max(0, active * 0.01 / weight - this.secondsPerUnit) * Math.min(1, weight / 20);
    }
  }

  /** Same causal features for training and live use. The callback sees an
   * absolute page index and its 53 inputs, in the order used by the trees. */
  samples(now: number, visit: (index: number, values: number[]) => void, only?: number) {
    const base = this.anchorIndex, t = this.anchorTime;
    if (base >= this.page.length || now < t + 0.08 || now - t > 2.4) return;
    let active = 0, voiced = 0, quiet = 0, gap = 0, last = 0, first = 0, level = 0, vocal = 0;
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const h = this.frames[i];
      if (h.t <= t) break;
      if (i >= this.frames.length - 5) level += h.db - this.loud;
      if (h.speech) {
        gap = Math.max(gap, quiet);
        quiet = 0;
        if (!last) last = h.t;
        first = h.t;
        active++;
        if (h.vowel) { voiced++; if (!vocal) vocal = h.t; }
      } else quiet++;
    }
    if (!last || active < 4 || !voiced || now - last > 0.19) return;
    const from = this.initial ? first - 0.01 : t;
    let count = 0, peak = 0, after110 = 0, after170 = 0;
    for (let i = this.peaks.length - 1; i >= 0; i--) {
      const p = this.peaks[i];
      if (p <= from + 0.025) break;
      if (!peak) peak = p;
      if (p > from + 0.11) after110++;
      if (p > from + 0.17) after170++;
      count++;
    }
    if (!count) return;
    const elapsed = now - from, budget = 0.01 * active;
    // Short energy and spectral changes near the boundary, relative to the
    // recent level. Microphone gain varies across devices.
    const short = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let j = 0; j < Math.min(20, this.frames.length); j++) {
      const frame = this.frames[this.frames.length - 1 - j];
      const block = j < 5 ? 0 : j < 10 ? 3 : 6;
      const scale = j < 10 ? 0.2 : 0.1;
      short[block] += Math.max(-40, frame.db - this.loud) * scale;
      short[block + 1] += frame.zcr * scale;
      short[block + 2] += frame.share * scale;
    }
    let letters = 0, syllables = 0, weight = 0, stop = 0;
    const before = this.page[base - 1];
    for (let k = base; k < Math.min(base + 4, this.page.length); k++) {
      const word = this.page[k];
      letters += word.letters;
      syllables += word.syllables;
      weight += word.weight;
      stop += word.stop;
      const n = k - base + 1;
      if (elapsed < n * 0.065) break;
      if (!word.letters || (only !== undefined && only !== k)) continue;
      const expected = clamp(this.pace, 0.034, 0.115) * weight;
      visit(k, [
        +this.en, n, +this.initial, letters, syllables, weight, word.letters, word.syllables, word.stop, stop,
        before?.stop ?? 0, before?.letters ?? 0, elapsed, budget, voiced * 0.01, gap, now - last, now - vocal,
        first - from, count, after110, after170, count - syllables, after110 - syllables, Math.max(0, now - peak),
        peak - from, level / 5, this.pace, this.intervals.length, expected, elapsed - expected, budget - expected,
        elapsed / weight, budget / weight, (elapsed + budget) / (2 * expected), peak - from - expected,
        elapsed - 0.055 * weight, budget - 0.055 * weight, voiced / weight, weight / (count + 0.1),
        ...short, short[0] - short[3], short[0] - short[6], short[1] - short[4], short[2] - short[5],
      ]);
    }
  }

  get index() { return this.lead; }

  shown(visible: number, normal: number, now: number) {
    if (normal >= this.lead) this.lead = 0;
    if (visible !== Math.max(normal, this.lead)) this.movedAt = now;
  }

  /** The display holds the last painted word. Discard any unpainted
   * proposal immediately so a corrected hypothesis cannot revive it. */
  cancel() { this.lead = 0; }

  advance(now: number, visible: number, cursor: number, live = false) {
    // Use the fast cadence only once a Russian phrase has a text anchor.
    // The previous-word recheck and fresh-peak requirement still apply.
    const fluent = !this.en && !this.initial && this.continuous(now) && (live || this.anchorIndex > this.origin);
    const quick = this.fast || fluent;
    if (now - this.movedAt < (quick ? 0.06 : 0.08) || this.pauses.length >= 4 ||
        visible < this.anchorIndex || visible >= this.page.length - 1 ||
        visible >= cursor + (quick ? 8 : 5) || this.waitingForVoice(now, visible + 1)) return;
    const n = visible - this.anchorIndex + 1;
    // Only fluent speech can use the longer window. Start with a single
    // proposal on long opening words. Each subsequent step needs a new peak.
    const opening = this.fast && this.page[this.origin].letters <= 8;
    const cap = this.initial ? (opening ? 3 : 1) : (quick ? 4 : 3);
    if (n > 1 && this.lastPeak < this.movedAt - (this.en && this.fast ? 0.12 : 0.085)) return;
    if (n > cap || (n > 2 && this.slowdown > (quick ? 0.01 : 0.004)) || !this.hasSpeechVariation(now) ||
        this.lastPeak <= Math.max(this.leadPeak, this.quietAt)) return;
    this.samples(now, (index, inputs) => {
      if (index !== visible) return;
      const word = this.page[index];
      const weight = inputs[5], elapsed = inputs[12], active = inputs[13];
      const speech = inputs[14], quiet = inputs[16], peaks = inputs[19];
      if (speech < 0.035 || quiet > 0.095 || elapsed < 0.1 * n || peaks < Math.min(n, 3)) return;
      if (active < weight * (this.secondsPerUnit + this.slowdown) - 0.1) return;
      const difficult = word.syllables >= 3 || word.letters >= 7;
      // A late boundary on the preceding sentence can include its
      // last vowel. Do not borrow it across a pause to finish a long
      // Russian word before the child reaches the final syllable.
      if (!this.en && word.syllables >= 4 && n === 1 && this.page[index-1]?.stop === 2) {
        if (peaks < word.syllables) return;
        const start = this.peaks.length - word.syllables;
        for (let j = start + 1; j < this.peaks.length; j++)
          if (this.peaks[j] - this.peaks[j-1] >= .32) return;
      }
      if (difficult &&
          (peaks < word.syllables - 1 || active < Math.min(0.3, 0.06 * word.syllables))) return;
      if (n > 1 && now - this.movedAt < 0.04 + Math.min(0.35, 0.07 * word.syllables)) return;
      // A second boundary inferred from the same anchor needs more
      // confidence. Keep the conservative threshold at the far edge.
      const russian = n === 1 ? 0.32 : n <= 3 ? 0.4 : 0.7;
      const confidence = quick ? (this.en ? 0.43 : russian) : 0.7;
      // English vowel groups are a less reliable syllable count on long words.
      const caution = this.en && difficult ? 0.12 : 0;
      const paceGuard = quick && this.slowdown > 0.005 ? 0.1 : 0;
      const threshold = Math.min(0.98, confidence + 0.1 * word.stop + caution + paceGuard);
      if (logit(inputs, this.ensemble) < Math.log(threshold / (1 - threshold))) return;
      // A fast pair can come from two peaks inside one long word. Before
      // accepting the later boundary, re-score the PREVIOUS one against
      // the audio available now. This is a display check only.
      if (n > 1 && (now - this.movedAt < (quick ? 0.22 : 0.32) ||
          n >= 3 || this.page[visible - 1].syllables >= 3)) {
        let confirmed = false;
        const required = quick ? (this.en ? 0.9 : 0.93) : 0.97;
        this.samples(now, (_, prior) => {
          confirmed = logit(prior, this.ensemble) >= Math.log(required / (1 - required));
        }, visible - 1);
        if (!confirmed) return;
      }
      this.lead = index + 1;
      this.leadAt = now;
      this.leadFrom = this.anchorIndex;
      this.leadPeak = this.lastPeak;
    }, visible);
  }
}
