import { createFlameMotion, laughDuration, type ConversationFlame, type FlameFrame, type Tickle } from "./flameResponse";
import type { VoiceMood } from "../../server/shyraq-talk.mjs";
import { restingMouth, type VoiceShape } from "./guideArticulation";

export type ShyraqMood = "hello" | "listen" | "think" | "encourage" | "celebrate"
  | "surprised" | "sleep" | "oops" | "fire" | "look" | "wink" | VoiceMood;

export type ShyraqBeat = "hit" | "miss";
export interface ExpressionInput {
  mood: ShyraqMood;
  level: number;
  shape: VoiceShape;
  /** Voice activity on the child's turn. Never drives the jaw. */
  listening: number;
  conversation?: ConversationFlame;
  tickle?: Tickle;
  laughTime?: number;
  hit: number;
  miss: number;
  reduce: boolean;
}

// Hand positions are relative to the centre of the face, in a 384 px square.
// The same controls blend closed eyelids into arcs, and a smile into a vowel.
const rest = {
  tilt: 0, lift: 0, stretch: 0, x: 0, y: 0, eyes: 1, lids: 0, curve: 1, wink: 0,
  brows: .38, slope: 0, arch: 0, smile: .84, skew: 0, grin: 0, round: 0, blush: .55,
  lx: 129, ly: 63, rx: 129, ry: 63, palm: 0, thumb: 0, glow: .35, sparks: 0,
};
export type Pose = typeof rest;
const poses: Record<ShyraqMood, Pose> = {
  hello: { ...rest, tilt: -2, smile: 1, grin: .38, rx: 142, ry: -31, palm: 1, brows: .55, arch: .3 },
  cheerful: { ...rest, tilt: 3, lift: 4, smile: 1.1, grin: .55, skew: .4, blush: .8, rx: 147, ry: 16, palm: .8 },
  listen: { ...rest, tilt: 7, lift: 2, x: -1, y: -1, eyes: 1.09, brows: .8, arch: .6, smile: .63, rx: 111, ry: -16, palm: .8 },
  think: { ...rest, tilt: -6, x: 10, y: -8, eyes: .84, brows: .85, slope: -.23, arch: -1, smile: .06, skew: -.73, rx: 24, ry: 50, lx: 107, ly: 66 },
  curious: { ...rest, tilt: -10, x: 2, y: -2, eyes: 1.12, brows: .95, arch: -1.15, smile: .66, skew: .85, rx: 148, ry: 24, palm: .85 },
  gentle: { ...rest, tilt: 6, y: 1, eyes: .88, brows: .68, slope: .75, smile: .72, blush: .92, lx: 34, ly: 58, rx: 133, ry: 37, palm: .55 },
  calm: { ...rest, tilt: -3, eyes: .78, brows: .46, smile: .65, blush: .48, lx: 16, ly: 65, rx: 16, ry: 65, glow: .2 },
  proud: { ...rest, lift: 5, tilt: -4, eyes: .88, brows: .68, arch: .32, smile: 1.15, skew: -.55, grin: .46, rx: 139, ry: 4, thumb: 1, lx: 99, ly: 55, blush: 1, sparks: .55 },
  excited: { ...rest, lift: 7, tilt: 3, stretch: .03, eyes: 1.2, brows: .94, smile: 1, grin: 1, blush: 1, lx: 133, ly: -25, rx: 140, ry: -34, glow: 1, sparks: 1 },
  wink: { ...rest, lift: 4, tilt: 8, wink: 1, brows: .73, arch: -.66, skew: 1, smile: 1.13, grin: .26, blush: 1, rx: 140, ry: 6, thumb: 1, sparks: .35 },
  look: { ...rest, tilt: 5, x: 12, y: 1, eyes: 1.04, brows: .65, arch: .4, smile: .7, rx: 157, ry: 14, palm: .7 },
  encourage: { ...rest, tilt: -5, eyes: .95, brows: .75, slope: .42, smile: 1, skew: .53, blush: .8, rx: 138, ry: 4, thumb: 1 },
  oops: { ...rest, lift: -2, tilt: 4, eyes: 1.04, brows: .92, slope: 1, smile: -.32, round: .29, lx: 77, ly: 28, rx: 77, ry: 28 },
  surprised: { ...rest, lift: 6, stretch: .025, eyes: 1.24, brows: 1, slope: .27, smile: 0, round: 1, lx: 85, ly: 19, rx: 85, ry: 19, glow: .8 },
  celebrate: { ...rest, tilt: -4, lift: 7, lids: 1, brows: .62, smile: 1.2, grin: 1, blush: 1, lx: 137, ly: -33, rx: 137, ry: -33, glow: .89, sparks: 1 },
  fire: { ...rest, lift: 4, brows: .88, slope: -.7, smile: 1, grin: .54, lx: 136, ly: -8, rx: 139, ry: -24, glow: 1, sparks: 1 },
  sleep: { ...rest, lift: -4, tilt: -8, stretch: -.035, lids: 1, curve: -1, brows: .08, smile: .55, glow: .05, rx: 61, ry: 44, lx: 34, ly: 58 },
};

const keys = Object.keys(rest) as (keyof Pose)[];
const shapeKeys = Object.keys(restingMouth) as (keyof VoiceShape)[];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (a: number, b: number, speed: number, dt: number) => a + (b - a) * (1 - Math.exp(-speed * dt));
function pulse(age: number, duration: number) {
  return age < 0 || age >= duration ? 0 : Math.sin(Math.PI * age / duration) ** 2;
}

/** Blend expressions into the existing blink, gesture and articulation rig. */
function express(p: Pose, flame: FlameFrame & { amount: number }) {
  const base = flame.amount < 1 ? { ...p } : undefined;
  const { heat, frost, joy, tilt, energy, phase, still } = flame;
  const angry = heat * heat;
  const cold = frost * frost;
  const move = (value: number, hot: number, ice: number) => value + angry * (hot - value) + cold * (ice - value);
  p.brows = move(p.brows, .64, .83);
  p.slope = move(p.slope, -1.34, 1.1);
  p.arch = move(p.arch, .09, -.12);
  p.eyes = move(p.eyes, .88, 1.12);
  p.y = move(p.y, 1, 4);
  p.x = move(p.x, 0, 0);
  p.wink *= 1 - (angry + cold);
  p.lids *= 1 - (angry + cold);
  p.smile = move(p.smile, -.78, -.57) + joy * .35;
  p.round = move(p.round, .05, .11);
  p.grin = move(p.grin, 0, 0) + joy * .33;
  p.skew = move(p.skew, -.15, .17);
  p.blush = move(p.blush, .93, .14);
  p.lx = move(p.lx, 139, 19);
  p.rx = move(p.rx, 139, 19);
  p.ly = move(p.ly, 13, 58);
  p.ry = move(p.ry, 13, 58);
  p.palm *= 1 - (angry + cold);
  p.thumb *= 1 - (angry + cold);
  p.tilt = move(p.tilt, -2, -6) + 4 * tilt;
  p.lift = move(p.lift, 6, -6) + energy * 4;
  p.glow = Math.min(1, p.glow + .18 + heat * .3 + energy * .32);
  if (!still) {
    const ripple = Math.sin(phase * 1.3);
    p.ly -= energy * 10 + joy * (28 + 11 * ripple) + heat * ripple * 5;
    p.ry -= energy * 10 + joy * (28 - 11 * ripple) - heat * ripple * 5;
    p.lift = Math.min(15, p.lift + joy * (2 + 3 * ripple));
    p.tilt += heat * 1.9 * ripple;
  }

  // Blend *after* the base gesture, so an expressive reply still articulates
  // vowels and a tickle can settle back into the very same conversation.
  const { wonder, pride, laugh, beat } = flame;
  function blend(target: Pose, weight: number) {
    for (const key of keys) p[key] += (target[key] - p[key]) * weight;
  }
  if (wonder > .001) {
    blend(poses.surprised, wonder);
    p.eyes += .15 * wonder;
    p.y -= 4 * wonder;
    p.lift += wonder * (still ? 0 : 3 + 2 * Math.sin(phase * 1.9));
    p.lx -= 7 * wonder;
    p.rx -= 7 * wonder;
  }
  if (pride > .001) {
    const wink = p.wink;
    blend(poses.proud, pride);
    p.wink = wink;
    p.y -= 6 * pride;
    p.ly -= 27 * pride;
    p.lx -= 55 * pride;
    p.ry -= pride * (still ? 16 : 18 + 6 * Math.sin(phase * 1.55));
    p.tilt += 7 * pride;
    p.glow += .36 * pride;
  }
  if (laugh > .001) {
    const wobble = still ? 0 : Math.sin(phase * 3.2) * flame.side;
    blend({ ...poses.celebrate, tilt: 5 * flame.side + wobble * 7, lift: 4 + 10 * beat,
      stretch: -.012 - .017 * beat, grin: .56 + 1.04 * beat, smile: 1.34, curve: 1.3,
      lx: 62 - 12 * wobble, ly: 51 - 14 * beat, rx: 62 + 12 * wobble, ry: 51 - 14 * beat }, laugh);
  }
  if (base) for (const key of keys) p[key] = base[key] + (p[key] - base[key]) * flame.amount;
}

// One instance per avatar. Time is monotonic, in seconds. No React state or timers on the audio path.
export function createMotion(random = Math.random) {
  const pose = { ...rest };
  const animateFlame = createFlameMotion();
  const shape = { ...restingMouth };
  let previous: ShyraqMood | undefined;
  let contour = 0;
  let last = -1, entered = 0, nextBlink = 0, nextLook = 0, nextNod = 0;
  let nodAt = -10, stressAt = -10, lookX = 0, lookY = 0, focus = 0, jaw = 0;
  let lastLevel = 0, side = 1, glanceX = 0, glanceY = 0;

  return (now: number, input: ExpressionInput) => {
    const { mood, reduce } = input;
    const level = clamp(input.level);
    const reset = last < 0 || now - last > .5 || reduce;
    const dt = Math.max(0, Math.min(.065, now - last));
    last = now;
    if (previous !== mood || reset) {
      entered = now;
      nextNod = now + .17;
      nextLook = now + 1.15 + random() * .85;
      lookX = lookY = 0;
      nodAt = stressAt = -10;
      if (reset) nextBlink = now + 1.4 + random();
      else if (mood === "think" || previous === "sleep") nextBlink = now;
      previous = mood;
    }
    const age = now - entered;
    // Settle into the resting pose *before* blending so a new turn never snaps the hand back up.
    const target = { ...poses[mood] };
    if (!reduce && mood === "hello") {
      const settle = clamp((age - 1.55) * 2.1);
      target.ry += settle * 88;
      target.rx -= settle * 12;
      target.palm *= 1 - settle;
      target.grin *= 1 - settle * .65;
    }
    if (!reduce && mood === "celebrate") target.lids *= 1 - clamp((age - 1.1) * 3);
    // The eyes arrive before the hands. No discrete switch from ovals to happy arcs.
    for (const key of keys) {
      const speed = key === "x" || key === "y" || key === "eyes" ? 19
        : key === "lx" || key === "ly" || key === "rx" || key === "ry" ? 9 : 13;
      pose[key] = reset ? target[key] : ease(pose[key], target[key], speed, dt);
    }
    jaw = reset ? level : ease(jaw, level, level > jaw ? 38 : 24, dt);
    for (const key of shapeKeys) {
      const value = level ? input.shape[key] : restingMouth[key];
      shape[key] = reset ? value : ease(shape[key], value, key === "seal" ? 52 : 35, dt);
    }
    const p = { ...pose };
    const ageOfTouch = input.laughTime ?? (input.tickle ? now - input.tickle.at : Infinity);
    const duration = laughDuration(input.tickle?.language);
    const tickled = ageOfTouch >= 0 && ageOfTouch < duration;
    const reaction = mood === "proud" || mood === "surprised" ? mood : undefined;
    // The audio clock disappears on ended/stop, often well after the chuckle.
    // Keep one continuous visual envelope for the laugh AND its spoken reply.
    // Reversing during release picks up from the current amount.
    const replying = input.laughTime !== undefined && !tickled;
    const animated = !!reaction || tickled || replying;
    contour = reset ? Number(animated)
      : clamp(contour + (animated ? dt / .22 : -dt / .48));
    const amount = input.conversation ? 1 : contour * contour * (3 - 2 * contour);
    const signal = input.conversation;
    const cue = replying ? "happy" : signal && signal.cue !== "gold" ? signal.cue : reaction ?? "gold";
    const flame = amount > 0 ? { ...animateFlame({
      cue, energy: signal?.energy ?? 0, pitch: signal?.pitch ?? 0,
    }, jaw, dt, reduce, reset, tickled ? input.tickle : undefined, ageOfTouch), amount } : undefined;
    if (reduce) {
      if (flame) express(p, flame);
      return { p, jaw, shape, blink: 0, time: 0, sleep: mood === "sleep" && !tickled, flame };
    }

    // Glance away briefly, then return to eye contact. Listening stays focused.
    if (now >= nextLook) {
      if (lookX) {
        lookX = lookY = 0;
        nextLook = now + 2.1 + random() * 2.7;
      } else {
        lookX = (random() < .5 ? -1 : 1) * (mood === "listen" ? 1.3 : 3.6);
        lookY = random() * 3 - 1.5;
        nextLook = now + .24 + random() * .44;
      }
    }
    const blinkAge = now - nextBlink;
    const blink = mood === "sleep" || blinkAge < 0 ? 0 : clamp(Math.min(blinkAge / .065, (.195 - blinkAge) / .115));
    if (blinkAge >= .195) nextBlink = now + 2.1 + random() * 3.6;

    // Wait for real voice activity before acknowledging the child, then leave a generous pause.
    const hearing = mood === "listen" ? clamp(input.listening) : 0;
    focus = reset ? 0 : ease(focus, hearing, hearing > focus ? 10 : 4, dt);
    if (hearing > 0 && focus > .14 && now > nextNod) {
      nodAt = now;
      nextNod = now + 1.65 + random() * 1.55;
    }
    if (level > .29 && lastLevel <= .29 && now - stressAt > .46) {
      stressAt = now;
      side *= -1;
    }
    lastLevel = level;
    const emphasis = pulse(now - stressAt, .39);
    const nod = pulse(now - nodAt, .32) - .32 * pulse(now - nodAt - .26, .29);
    const hit = pulse(now - input.hit, .41);
    const miss = pulse(now - input.miss, .74);
    const breathe = Math.sin(now * (mood === "sleep" ? 1.55 : 2.18));
    const accent = pulse(age, .46);
    p.lift += breathe * 2.2 + 7 * hit - 5.5 * nod + emphasis * 2.4 + accent * 2;
    p.stretch += .008 * breathe - nod * .025 + emphasis * .011 + hit * .016;
    p.tilt += Math.sin(now * 1.42) * 1.1 + side * emphasis * 1.9 - nod * 2 + miss * 3;
    p.brows += emphasis * .2 + accent * .24 + focus * .2;
    p.arch += side * emphasis * .32;
    p.slope += miss * .62;
    p.smile += hit * .21 + focus * .15;
    glanceX = reset ? 0 : ease(glanceX, lookX, 30, dt);
    glanceY = reset ? 0 : ease(glanceY, lookY, 30, dt);
    p.y += nod * 3 + glanceY;
    p.x += glanceX;
    p.glow += focus * .26 + jaw * .34 + hit * .5;
    p.sparks += hit * .7;
    p.ry -= emphasis * 5 + breathe * 1.6;
    p.ly -= hit * 5 - breathe * 1.6;

    if (mood === "hello") {
      // A greeting has a beginning and an end. No constant waving during a whole conversation.
      const wave = Math.sin(age * 12.5) * clamp(1.6 - age);
      p.rx += wave * 13;
      p.ry += wave * 6;
    } else if (mood === "think") {
      p.x -= 6 * pulse(age - 1.2, 1.2);
      p.ry -= 5 * pulse(age - .36, .44);
    } else if (mood === "curious") {
      p.arch -= .28 * pulse(age - .4, .72);
    } else if (mood === "proud" || mood === "cheerful") {
      p.wink = pulse(age - .42, .46);
    } else if (mood === "excited" || mood === "celebrate" || mood === "fire") {
      const bounce = pulse(age - .14, .47) + .65 * pulse(age - .62, .52);
      p.lift += 7 * bounce;
      p.ly -= 11 * bounce;
      p.ry -= 8 * bounce;
      if (mood === "excited") p.lids = Math.max(p.lids, pulse(age - .47, .58));
    }
    if (flame) express(p, flame);
    return { p, jaw, shape, blink, time: now, sleep: mood === "sleep" && !tickled, flame };
  };
}
export type ShyraqFrame = ReturnType<ReturnType<typeof createMotion>>;
