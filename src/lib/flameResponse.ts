import type { Language } from "./types";
import type { VoiceMood } from "../../server/shyraq-talk.mjs";

/** Conversation animation signals. No audio or transcript is kept on the avatar. */
export type FlameCue = "gold" | "happy" | "angry" | "cold" | "surprised" | "proud" | "laugh";

const unit = (x: number) => Math.max(0, Math.min(1, x));
const ease = (a: number, b: number, dt: number, rate: number) => a + (b - a) * (1 - Math.exp(-dt * rate));

// Only conversation uses these inflections. Never add emotion tags to an isolated
// word, a warm-up or the narration. Keep the safety response calm.
const delivery = { happy: "cheerful", angry: "calm", cold: "gentle", surprised: "excited", proud: "proud", laugh: "cheerful" } as const;
export function flameTone(cue: FlameCue, original: VoiceMood): VoiceMood {
  if (original === "calm" || cue === "gold") return original;
  return delivery[cue];
}

/** Use the child's reaction as context, then let each sentence have its own inflection.
 * The text and sentence boundaries also drive the captions and must stay intact. */
export function conversationTones(sentences: string[], cue: FlameCue, mood: VoiceMood): VoiceMood[] {
  const base = flameTone(cue, mood);
  const lines = sentences.map(text => text.trim().toLowerCase().replace(/\u0301/gu, ""));
  const reassuring = cue === "cold" || lines.some(line =>
    /^(?:я рядом|не переживай|мне жаль|ничего страшного|не бойся|не спеши|я тебя понимаю|уайымдама|қорықпа|асықпа|мен жаныңдамын|сені түсінемін|ештеңе етпейді)(?!\p{L})/u.test(line));

  return lines.map((line, i): VoiceMood => {
    if (base === "calm") return "calm";
    const question = /\?[!?.…»”"')]*$/u.test(line);
    if (reassuring) return question ? "calm" : "gentle";
    if (question) return "curious";
    if (/![!.…»”"')]*$/u.test(line)) {
      if (/^(?:ого|ух ты|вот это да|мәссаған|апырмай|керемет екен)(?!\p{L})/u.test(line)) return "excited";
      if (/^(?:молодец|умница|горжусь|у тебя получилось|жарайсың|мақтанамын|сенің қолыңнан келді)(?!\p{L})/u.test(line)) return "proud";
      if (/^(?:здорово|класс|спасибо|ура|керемет|тамаша|рақмет|алақай)(?!\p{L})/u.test(line)) return "cheerful";
    }
    // Acknowledgement before a question, or an explanation after an exclamation.
    if (base === "curious" && lines.length > 1) return "gentle";
    if (i && /![»”"')]*$/u.test(lines[i - 1])) return "gentle";
    return base;
  });
}

// A shouted «Ура!» is still joyful.
// Match whole tokens so, for example, "mad" in "made" cannot trigger a flare.
const cues: [FlameCue, RegExp][] = [
  ["surprised", /^(?:ого+|вау+|таңғажайып|ухты|удив(?:и|л|ля)\p{L}*|изум(?:и|л)\p{L}*|ничегосебе|wow+|whoa+|surpris(?:e|ed|ing|es)|amaz(?:ed|ing)|таңғал\p{L}*|таңдан\p{L}*|мәссаған|апырмай)$/u],
  ["proud", /^(?:горжусь|гордимся|горди(?:сь|тся|шься|тесь)|горд(?:ый|ая|ость|о|а|ы|ым|ишься)?|proud(?:ly)?|pride|мақтан(?:амын|ам|амыз|шы|сын|асың|ады|ған|ып)?|мақтаныш\p{L}*)$/u],
  ["laugh", /^(?:посме[йю]\p{L}*|рассме[йю]\p{L}*|хаха\p{L}*|хихи\p{L}*|щекот\p{L}*|пощекоч\p{L}*|хохоч\p{L}*|хохот\p{L}*|laugh\p{L}*|giggl\p{L}*|tickl\p{L}*|haha\p{L}*|hehe\p{L}*|қытық\p{L}*|күлші|күлейік)$/u],
  ["happy", /^(?:ура+|рад(?:а|ы|ость|уюсь|уйся)?|весел\p{L}*|улыб\p{L}*|счастлив\p{L}*|смешно|сме[йю]\p{L}*|получилось|happy|happier|yay+|hooray|joy\p{L}*|smile|funny|excited|қуан\p{L}*|көңілді|бақытты\p{L}*|күл\p{L}*)$/u],
  ["angry", /^(?:злюсь|зли\p{L}*|злой|злая|злость|зол|разозл\p{L}*|серди\p{L}*|сержусь|рассер\p{L}*|ярост\p{L}*|злюк\p{L}*|бешенств\p{L}*|angry|mad|furious|rage|angrier|ашу(?:лан|лы|ым|ың|ға)\p{L}*|ызал\p{L}*)$/u],
  ["cold", /^(?:разочар\p{L}*|огорч\p{L}*|одиноко|печаль\p{L}*|грущу|груст\p{L}*|обидно|расстро\p{L}*|остынь|остыл\p{L}*|остыв\p{L}*|замерз\p{L}*|ледян\p{L}*|sad|lonely|upset|disappoint\p{L}*|icy|cold|freeze|downhearted|мұң\p{L}*|ренжі\p{L}*|өкін\p{L}*|суық|көңілсіз\p{L}*)$/u],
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
    if ((words[i - 1] === "ух" && words[i] === "ты") ||
        (words[i - 1] === "ничего" && words[i] === "себе") ||
        (words[i - 1] === "таң" && /^қал/u.test(words[i]))) effect = "surprised";
    if (words[i] === words[i - 1] && /^(?:ха|хи|ha|he)$/u.test(words[i])) effect = "laugh";
    const command = colour.test(words[i - 1]) || colour.test(words[i + 1]) || words.length === 1;
    if (command && /^(?:красный|красным|red|қызыл)$/u.test(words[i])) effect = "angry";
    if (command && /^(?:синий|синим|голубым|blue|көк)$/u.test(words[i])) effect = "cold";
    if (command && /^(?:золотым|золотой|gold|golden|алтын)$/u.test(words[i])) effect = "happy";
    if (words[i] === "жоқ" && /^күй/u.test(words[i - 1]) && words[i - 2] === "көңіл") effect = "cold";
    if (effect) {
      const negated = negative.test(words[i - 1])
        || (/^(?:очень|совсем|really|very|so)$/u.test(words[i - 1]) && negative.test(words[i - 2])) || (colour.test(words[i - 1]) && negative.test(words[i - 2]))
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

// A gesture is local to the mounted avatar. It never writes to the conversation,
// changes the turn or feeds sound into the voice meter.
export const laughDuration = (language?: Language) => language === "kk" ? .89 : 1.2;
export interface Tickle { at: number; side: number; language?: Language }
export function tickleAt(previous: Tickle | undefined, seconds: number, x: number, language?: Language): Tickle {
  if (previous && seconds - previous.at < 1.65) return previous;
  return { at: seconds, language, side: x < .5 ? 1 : -1 };
}

// Measured vocal peaks in the selected recording. Decay into a smile
// between the breaths. Never use the microphone level to animate laughter.
const chuckles = [[.11, .16, .65], [.45, .14, .85], [.64, .17, 1], [.82, .11, .53], [.94, .095, .34]];
// Azhar laughs twice, then takes a breath before saying «Қойшы!» in the same take.
const kazakhChuckles = [[.29, .12, 1], [.44, .078, .72], [.65, .2, .23]];
function laughBeat(seconds: number, language?: Language) {
  let value = 0;
  for (const [centre, radius, strength] of language === "kk" ? kazakhChuckles : chuckles) {
    const d = (seconds - centre) / radius;
    if (Math.abs(d) < 1) value = Math.max(value, strength * (.5 + .5 * Math.cos(Math.PI * d)));
  }
  return value;
}

// A touch animates only the eyelids and smile. Keep this separate from
// conversation laughter, which is an intentional whole-character emotion.
export function createTickleFace() {
  let weight = 0, side = 1;
  return (touch: Tickle | undefined, elapsed: number, playing: boolean, dt: number, reduce = false, reset = false) => {
    const laughing = !!touch && elapsed >= 0 && elapsed < laughDuration(touch.language);
    const active = laughing || playing;
    if (touch && active) side = touch.side;
    weight = reset || reduce ? Number(active) : unit(weight + (active ? dt / .22 : -dt / .48));
    if (!weight) return;
    const amount = weight * weight * (3 - 2 * weight);
    const beat = laughing && !reduce ? laughBeat(elapsed, touch?.language) : 0;
    return { amount, beat, side };
  };
}

/** The body follows vowel energy, the plume follows a little later.
 * Colour changes more slowly so it cannot blink with individual syllables. */
export function createFlameMotion(inferTemperature = true) {
  let energy = 0, plume = 0, tilt = 0, heat = 0, frost = 0, joy = 0, phase = 0, strong = 0, soft = 0;
  let wonder = 0, pride = 0, laugh = 0, giggleTime = 0;
  return (signal: Pick<ConversationFlame, "energy" | "pitch" | "cue">, jaw: number, dt: number, reduce: boolean, reset: boolean) => {
    const level = unit(signal.energy);
    const power = Math.max(level, jaw * .76);
    const fixed = reduce || reset;
    const smooth = (a: number, b: number, rate: number) => fixed ? b : ease(a, b, dt, rate);
    // Short noises cannot change the palette. A sustained crescendo warms the edge;
    // a soft falling phrase cools it. Only an explicit cue gives a full red/blue face.
    strong = fixed ? 0 : smooth(strong, unit((level - .68) * 3.2), 3);
    soft = fixed ? 0 : smooth(soft, level > .08 && level < .43 ? unit(.56 - signal.pitch) : 0, 2.3);
    const cue = signal.cue;
    const plain = inferTemperature && cue === "gold";
    heat = smooth(heat, cue === "angry" ? 1 : plain ? unit((strong - .43) * 1.25) : 0, 4);
    frost = smooth(frost, cue === "cold" ? 1 : plain ? unit((soft - .32) * .95) : 0, 3.5);
    joy = smooth(joy, cue === "happy" ? 1 : 0, 5);
    wonder = smooth(wonder, cue === "surprised" ? 1 : 0, 9);
    pride = smooth(pride, cue === "proud" ? 1 : 0, 6);
    if (cue !== "laugh" || reset) giggleTime = 0;
    else if (!reduce) giggleTime += dt;
    laugh = smooth(laugh, cue === "laugh" ? 1 : 0, 13);
    const beat = reduce || cue !== "laugh" ? 0 : laughBeat(giggleTime);
    energy = reduce ? 0 : smooth(energy, power, power > energy ? 13 : 5.5);
    plume = reduce ? 0 : smooth(plume, energy, 6);
    tilt = reduce ? 0 : smooth(tilt, signal.pitch * level, 6);
    if (!reduce) phase += dt * (2.55 + plume * 3.7 + heat * 2.8 - frost * 1.15);
    return { heat, frost, joy, wonder, pride, laugh, beat, side: 1, energy, plume, tilt, phase: reduce ? 0 : phase, still: reduce };
  };
}
export type FlameFrame = ReturnType<ReturnType<typeof createFlameMotion>>;
