export type VoiceShape = { round: number; wide: number; opening: number; seal: number };
export type GlyphTiming = readonly [character: string, start: number, end: number];
type Cue = { start: number; end: number; shape: VoiceShape };

export const restingMouth: VoiceShape = { round: 0, wide: 0, opening: 0, seal: 0 };
/** The seven classic mouth shapes (visemes). */
export const shapes = {
  open: { round: .14, wide: .5, opening: 1, seal: 0 },        // а ә я a
  mid: { round: .05, wide: .62, opening: .8, seal: 0 },      // э е ё(after the glide) e
  smile: { round: 0, wide: 1, opening: .55, seal: 0 },         // и ы і y i
  roundOpen: { round: .82, wide: .03, opening: .86, seal: 0 },// о ө o
  round: { round: 1, wide: 0, opening: .6, seal: 0 },        // у ү ұ ю u w
  soft: { round: .18, wide: .28, opening: .32, seal: 0 },     // other consonants: slightly open
  closed: { round: 0, wide: 0, opening: 0, seal: 1 },         // м б п m b p
};
export type Viseme = keyof typeof shapes;

export function visemeFor(letter: string): Viseme | null {
  if (/[аәяa]/iu.test(letter)) return "open";
  if (/[оөo]/iu.test(letter)) return "roundOpen";
  if (/[уұүюёuw]/iu.test(letter)) return "round";
  if (/[иыіyij]/iu.test(letter)) return "smile";
  if (/[еэe]/iu.test(letter)) return "mid";
  if (/[мбпmbp]/iu.test(letter)) return "closed";
  return /\p{L}/u.test(letter) ? "soft" : null;
}

function shapeFor(letter: string) {
  const viseme = visemeFor(letter);
  return viseme ? shapes[viseme] : restingMouth;
}

export function buildMouthTrack(buffer: AudioBuffer, text: string, alignment?: readonly GlyphTiming[]) {
  if (alignment?.length) {
    return alignment.map(([letter, start, end]) => ({ start, end, shape: shapeFor(letter) }));
  }

  // Use the decoded clip's voiced regions as the clock for local synthesis.
  const samples = buffer.getChannelData(0);
  const stride = Math.max(1, Math.round(buffer.sampleRate / 80));
  const timeStep = stride / buffer.sampleRate;
  const cumulative = [0];
  for (let start = 0; start < samples.length; start += stride) {
    const end = Math.min(start + stride, samples.length);
    let energy = 0;
    for (let i = start; i < end; i += 4) energy += samples[i] ** 2;
    const rms = Math.sqrt(energy / Math.ceil((end - start) / 4));
    cumulative.push(cumulative[cumulative.length - 1] + Math.max(.04, Math.min(1, (rms - .007) * 32)));
  }
  const letters = [...text.normalize("NFC")].filter(character => /\p{L}/u.test(character) && !/[ьъ]/iu.test(character));
  const weights = letters.map(letter => {
    const shape = shapeFor(letter);
    return shape === shapes.soft ? .68 : shape === shapes.closed ? .58 : 1.22;
  });
  const weightTotal = weights.reduce((sum, value) => sum + value, 0);
  const voicedTotal = cumulative[cumulative.length - 1];
  let frame = 0, position = 0, start = 0;
  return letters.map((letter, i) => {
    position += weights[i] / weightTotal * voicedTotal;
    while (frame + 1 < cumulative.length && cumulative[frame + 1] < position) frame++;
    const fraction = (position - cumulative[frame]) / ((cumulative[frame + 1] ?? voicedTotal + 1) - cumulative[frame]);
    const end = Math.min(buffer.duration, (frame + fraction) * timeStep);
    const cue = { start, end, shape: shapeFor(letter) };
    start = end;
    return cue;
  });
}

export function mouthAt(cues: readonly Cue[], seconds: number) {
  let start = 0, end = cues.length;
  while (start < end) {
    const middle = (start + end) >> 1;
    if (cues[middle].end <= seconds) start = middle + 1;
    else end = middle;
  }
  const cue = cues[start];
  return cue && seconds >= cue.start ? cue.shape : restingMouth;
}
