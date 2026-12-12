/**
 * A tiny acoustic tracker of the reader's voice: syllable nuclei (vowel peaks) and pauses, from the
 * microphone samples alone. No model, no network, nothing stored: a few filters per sample and a
 * peak picker per 10 ms hop (about 0.05 ms of CPU per 21 ms microphone block on a phone).
 *
 * Method (the classic sonority-envelope syllable detector: Mermelstein 1975; de Jong & Wempe 2009,
 * "peaks in intensity preceded and followed by dips, discarding unvoiced peaks"):
 *  - band energy 250-2500 Hz (where vowel formants carry most energy; a one-pole high-pass and two
 *    one-pole low-passes), in dB per 10 ms hop, smoothed over three hops;
 *  - a nucleus is a peak at least `minAbove` dB over the room's noise floor and within `range` dB of
 *    the loudest recent peak, voiced (few zero crossings, band energy a fair share of all energy),
 *    and followed by a dip of `dip` dB. It is reported when that dip is seen, i.e. as the vowel
 *    fades: for the last syllable of a word that is close to the word's end;
 *  - two nuclei are at least `minGap` s apart (a child reads at most ~7 syllables a second);
 *  - silence: `pauseAfter` s with the envelope under the speech threshold.
 *
 * Pure (no DOM, no Web Audio), so the app (ReadingAudio) and the latency harness run the same code.
 */
export interface Nucleus {
  /** Seconds on the tracker clock (samples pushed / rate): the vowel's peak. */
  peak: number;
  /** When the nucleus was confirmed (the dip after it was seen). */
  at: number;
  /** Peak level above the noise floor, dB. */
  strength: number;
}

export class SyllableTracker {
  static tuning = {
    minAbove: 9,     // dB over the noise floor for a nucleus
    range: 22,       // dB under the loudest recent peak, at most
    dip: 2.5,        // dB the envelope must fall after a peak (and rise after a dip) to count
    minGap: 0.085,   // seconds between two nuclei, at least
    maxZcr: 0.32,    // zero crossings per sample at the peak, at most (fricatives are above)
    minBandShare: 0.18, // band energy / all energy at the peak, at least
    speechAbove: 7,  // dB over the noise floor for "voice present"
    pauseAfter: 0.16, // seconds under that level = a pause
  };

  private readonly hopSize: number;
  private hp = 0; private hpPrev = 0; private lp1 = 0; private lp2 = 0;
  private readonly aHp: number; private readonly aLp: number;
  private band = 0; private all = 0; private zc = 0; private lastSign = 0; private count = 0;
  private samples = 0;
  private history: number[] = [];
  private floor = NaN;
  private loud = -Infinity;
  private rising = true;
  private candidate = { level: -Infinity, time: 0, voiced: false };
  private valley = Infinity;
  private lastNucleus = -Infinity;
  private quietSince = 0;
  private speaking = false;

  /** A nucleus was confirmed. */
  onNucleus?: (nucleus: Nucleus) => void;
  /** Voice started (`true`) or a pause began (`false`). */
  onVoice?: (speaking: boolean, time: number) => void;

  constructor(private readonly rate: number) {
    this.hopSize = Math.max(1, Math.round(rate * 0.01));
    this.aHp = Math.exp(-2 * Math.PI * 250 / rate);
    this.aLp = Math.exp(-2 * Math.PI * 2500 / rate);
  }

  /** Seconds of audio seen. */
  get clock() { return this.samples / this.rate; }
  get isSpeaking() { return this.speaking; }

  push(samples: Float32Array) {
    const { aHp, aLp } = this;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      // One-pole high-pass (DC, rumble, the voice's fundamental below 250 Hz) then two low-passes.
      this.hp = aHp * (this.hp + x - this.hpPrev);
      this.hpPrev = x;
      this.lp1 = (1 - aLp) * this.hp + aLp * this.lp1;
      this.lp2 = (1 - aLp) * this.lp1 + aLp * this.lp2;
      this.band += this.lp2 * this.lp2;
      this.all += x * x;
      const sign = x > 0 ? 1 : x < 0 ? -1 : 0;
      if (sign && this.lastSign && sign !== this.lastSign) this.zc++;
      if (sign) this.lastSign = sign;
      this.samples++;
      if (++this.count === this.hopSize) this.step();
    }
  }

  /** Per-hop features (dB of the band energy, zero crossings per sample, band share), for evaluation dumps. */
  onHop?: (db: number, zcr: number, share: number, time: number) => void;

  private step() {
    const n = this.count;
    const band = this.band / n, all = this.all / n, zcr = this.zc / n;
    this.band = this.all = this.zc = this.count = 0;
    const time = this.samples / this.rate; // end of this hop
    const db = 10 * Math.log10(band + 1e-10);
    const share = all > 0 ? band / all : 0;
    this.onHop?.(db, zcr, share, time);
    this.hop(db, zcr, share, time);
  }

  /** The decision for one 10 ms hop (separate from the filters, so a dump of features can be replayed). */
  hop(db: number, zcr: number, share: number, time: number) {
    this.history.push(db);
    if (this.history.length > 3) this.history.shift();
    const level = this.history.reduce((a, b) => a + b, 0) / this.history.length;
    const t = SyllableTracker.tuning;
    // Noise floor: follows quiet stretches down at once, rises slowly (about 3 dB a second).
    if (!Number.isFinite(this.floor) || level < this.floor) this.floor = level;
    else this.floor += 0.03;
    this.loud = Math.max(this.loud - 0.05, level); // the loudest recent level, decays 5 dB a second
    const voiced = zcr <= t.maxZcr && share >= t.minBandShare;

    // Voice and pauses.
    const speech = level >= this.floor + t.speechAbove;
    if (speech) {
      this.quietSince = time;
      if (!this.speaking) { this.speaking = true; this.onVoice?.(true, time); }
    } else if (this.speaking && time - this.quietSince >= t.pauseAfter) {
      this.speaking = false;
      this.onVoice?.(false, time);
    }

    // Peaks and dips with hysteresis.
    if (this.rising) {
      if (level > this.candidate.level) this.candidate = { level, time, voiced };
      else if (level < this.candidate.level - t.dip) {
        const c = this.candidate;
        if (c.voiced && c.level >= this.floor + t.minAbove && c.level >= this.loud - t.range && c.time - this.lastNucleus >= t.minGap) {
          this.lastNucleus = c.time;
          this.onNucleus?.({ peak: c.time, at: time, strength: c.level - this.floor });
        }
        this.rising = false;
        this.valley = level;
      }
    } else {
      if (level < this.valley) this.valley = level;
      else if (level > this.valley + t.dip) {
        this.rising = true;
        this.candidate = { level, time, voiced };
      }
    }
  }
}
