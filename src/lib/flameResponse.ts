/** Conversation-only animation signals. No audio or transcript is kept on the avatar. */
export type FlameCue = "gold" | "happy" | "angry" | "cold";

const unit = (x: number) => Math.max(0, Math.min(1, x));
const ease = (a: number, b: number, dt: number, rate: number) => a + (b - a) * (1 - Math.exp(-dt * rate));

// Words direct the character, not the voice model. A shouted «Ура!» is still joyful.
// Match whole tokens so, for example, "mad" in "made" cannot trigger a flare.
const cues: [FlameCue, RegExp][] = [
  ["happy", /^(?:ура+|рад(?:а|ы|ость|уюсь|уйся)?|весел\p{L}*|улыб\p{L}*|счастлив\p{L}*|смешно|сме[йю]\p{L}*|получилось|happy|happier|yay+|hooray|joy\p{L}*|smile|funny|excited|қуаны\p{L}*|көңілді|бақытты\p{L}*|күл\p{L}*)$/u],
  ["angry", /^(?:злюсь|зли\p{L}*|злой|злая|злость|зол|разозл\p{L}*|серди\p{L}*|сержусь|рассер\p{L}*|ярост\p{L}*|злюк\p{L}*|бешенств\p{L}*|angry|mad|furious|rage|angrier|ашу\p{L}*|ызал\p{L}*)$/u],
  ["cold", /^(?:разочар\p{L}*|огорч\p{L}*|грущу|груст\p{L}*|обидно|расстро\p{L}*|остынь|остыл\p{L}*|остыв\p{L}*|замерз\p{L}*|ледян\p{L}*|sad|upset|disappoint\p{L}*|icy|cold|freeze|downhearted|мұң\p{L}*|ренжі\p{L}*|өкін\p{L}*|суық|көңілсіз\p{L}*)$/u],
];
const negative = /^(?:не|нет|not|never|don't|dont|isn't|isnt|емес\p{L}*|жоқ)$/u;
export function flameCue(text: string): FlameCue {
  const words = text.toLowerCase().replace(/ё/gu, "е").replace(/’/gu, "'").match(/[\p{L}']+/gu) ?? [];
  // Colour names only act as directions ("turn red"), not as story titles.
  const colour = /^(?:стань|будь|сделайся|покажи|turn|go|be|become|бол|болшы)$/u;
  let cue: FlameCue = "gold";
  for (let i = 0; i < words.length; i++) {
    const match = cues.find(([, re]) => re.test(words[i]));
    let effect = match?.[0];
    const command = colour.test(words[i - 1]) || colour.test(words[i + 1]) || words.length === 1;
    if (command && /^(?:красный|красным|red|қызыл)$/u.test(words[i])) effect = "angry";
    if (command && /^(?:синий|синим|голубым|blue|көк)$/u.test(words[i])) effect = "cold";
    if (command && /^(?:золотым|золотой|gold|golden|алтын)$/u.test(words[i])) effect = "happy";
    if (effect) {
      const negated = negative.test(words[i - 1]) || (colour.test(words[i - 1]) && negative.test(words[i - 2]))
        || /^(?:емес|жоқ)/u.test(words[i + 1]);
      cue = negated ? "gold" : effect;
    }
  }
  return cue;
}

/** Find a periodic component for the tip's motion. Sample ~30 ms at ~8 kHz.
 * Aperiodic sounds, clipping clicks and DC have no usable pitch. */
export function voicePitch(block: Float32Array, rate: number): number {
  const step = Math.max(1, Math.round(rate / 8000));
  const hz = rate / step;
  const size = Math.min(Math.floor(block.length / step), Math.round(hz * .035));
  const end = Math.min(Math.floor(hz / 88), Math.floor(size / 2));
  if (size < 100) return 0;
  const offset = block.length - size * step;
  let mean = 0;
  for (let i = 0; i < size; i++) mean += block[offset + i * step];
  mean /= size;
  let best = 0, lag = 0;
  for (let d = Math.floor(hz / 560); d <= end; d++) {
    let product = 0, power = 0;
    for (let i = 0; i < size - d; i++) {
      const a = block[offset + i * step] - mean, b = block[offset + (i + d) * step] - mean;
      product += a * b;
      power += a * a + b * b;
    }
    const correlation = power > .0005 ? 2 * product / power : 0;
    // Prefer the first strong peak over later harmonics.
    if (correlation > best) { best = correlation; lag = d; }
    else if (best > .76 && correlation < best - .025) break;
  }
  return best > .61 && lag ? hz / lag : 0;
}

/** A single local listener per open conversation. The reader and its ASR are independent. */
export class ConversationFlame {
  cue: FlameCue = "gold";
  energy = 0;
  pitch = 0;
  private base = 0;
  private voiced = 0;

  listen = (block: Float32Array, rate: number, rms: number) => {
    const pitch = rms > .004 ? voicePitch(block, rate) : 0;
    const dt = Math.min(.09, block.length / rate);
    if (pitch) {
      if (!this.base) this.base = pitch;
      const relative = Math.log2(pitch / this.base);
      if (Math.abs(relative) < .88) this.base = ease(this.base, pitch, dt, 1.3);
      this.pitch = Math.max(-1, Math.min(1, relative * 2.25));
      this.voiced = Math.min(1, this.voiced + dt * 8);
    } else {
      this.voiced = Math.max(0, this.voiced - dt * 4);
      this.pitch *= .7;
    }
    this.energy = unit((20 * Math.log10(Math.max(rms, .00001)) + 49) / 33) * this.voiced;
  };

  quiet() {
    this.energy = this.pitch = this.voiced = 0;
  }

  respond(text: string) {
    this.quiet();
    this.cue = flameCue(text);
  }
}

/** The body follows vowel energy. The plume follows a little later, like a rising flame.
 * Colour has a much slower envelope so it cannot blink with individual syllables. */
export function createFlameMotion() {
  let energy = 0, plume = 0, tilt = 0, heat = 0, frost = 0, joy = 0, phase = 0, strong = 0, soft = 0;
  return (signal: ConversationFlame, jaw: number, dt: number, reduce: boolean, reset: boolean) => {
    const level = unit(signal.energy);
    const power = Math.max(level, jaw * .76);
    const fixed = reduce || reset;
    const smooth = (a: number, b: number, rate: number) => fixed ? b : ease(a, b, dt, rate);
    // Short noises cannot change the palette. A sustained crescendo warms the edge;
    // a soft falling phrase cools it. Only an explicit cue gives a full red/blue face.
    strong = fixed ? 0 : smooth(strong, unit((level - .68) * 3.2), 3);
    soft = fixed ? 0 : smooth(soft, level > .08 && level < .43 ? unit(.56 - signal.pitch) : 0, 2.3);
    const plain = signal.cue === "gold";
    heat = smooth(heat, signal.cue === "angry" ? 1 : plain ? unit((strong - .43) * 1.25) : 0, 4);
    frost = smooth(frost, signal.cue === "cold" ? 1 : plain ? unit((soft - .32) * .95) : 0, 3.5);
    joy = smooth(joy, signal.cue === "happy" ? 1 : 0, 5);
    energy = reduce ? 0 : smooth(energy, power, power > energy ? 13 : 5.5);
    plume = reduce ? 0 : smooth(plume, energy, 6);
    tilt = reduce ? 0 : smooth(tilt, signal.pitch * level, 6);
    if (!reduce) phase += dt * (2.55 + plume * 3.7 + heat * 2.8 - frost * 1.15);
    return { heat, frost, joy, energy, plume, tilt, phase: reduce ? 0 : phase, still: reduce };
  };
}
export type FlameFrame = ReturnType<ReturnType<typeof createFlameMotion>>;
