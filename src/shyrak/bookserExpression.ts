import { createFlameMotion, type ConversationFlame, type FlameCue, type FlameFrame } from "../lib/flameResponse";
import type { ShyraqMood } from "../lib/shyraqMotion";

export type ExpressionInput = {
  mood?: ShyraqMood;
  cue?: FlameCue;
  conversation?: ConversationFlame;
  listeningLevel?: { readonly current: number };
  /** A steady reward for reading, independent of microphone loudness. */
  readingLight?: number;
};

export const unitLight = (value = 0) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

// An explicit reaction (including a tickle) wins over a sentence's delivery.
// A calm voice can accompany a red flame, a gentle one an icy flame.
export function expressionCue({ cue, conversation, mood }: ExpressionInput, tone?: ShyraqMood): FlameCue {
  if (cue) return cue;
  if (conversation && conversation.cue !== "gold") return conversation.cue;
  switch (tone ?? mood) {
    case "surprised": return "surprised";
    case "proud": return "proud";
    case "celebrate": case "excited": case "cheerful": case "fire": return "happy";
    default: return "gold";
  }
}

export type BookserFrame = ReturnType<ReturnType<typeof createExpression>>;

/** A voice in the room changes the gaze and tips. Only the guide drives lip sync. */
export function createExpression() {
  const motion = createFlameMotion(false); // Volume alone cannot signal anger or disappointment.
  let light = 0;
  return (input: ExpressionInput, tone: ShyraqMood | undefined, speaking: number, dt: number) => {
    const cue = expressionCue(input, tone);
    const energy = Math.max(unitLight(input.conversation?.energy), unitLight(input.listeningLevel?.current) * .75);
    const pitch = input.conversation?.pitch ?? 0;
    const frame = motion({ cue, energy, pitch }, unitLight(speaking), dt, false, false);
    light += (unitLight(input.readingLight) - light) * (1 - Math.exp(-dt * 2.5));
    return { ...frame, light };
  };
}

/** Per-eye controls in eye radii. The renderer mirrors the tilt for the right eye. */
export function expressionEyes(f: FlameFrame) {
  const smile = f.laugh * (.5 + .36 * f.beat);
  return {
    tilt: f.heat * .52 - f.frost * .42,
    upper: Math.min(.68, f.heat * .39 + f.frost * .32 + f.laugh * (.2 + .36 * f.beat)),
    lower: Math.min(.91, smile + f.heat * .04),
    pupil: 1 + f.wonder * .22 + f.joy * .12 + f.frost * .09 - f.heat * .08,
    // The eyes of a proud Bookser lift together. Sad eyes look down.
    gazeY: f.frost * .59 - f.pride * .42 - f.wonder * .22 - f.tilt * .26,
    focus: Math.min(.8, f.heat * .72 + f.wonder * .65 + f.frost * .55 + f.pride * .47 + f.energy * .3),
  };
}
