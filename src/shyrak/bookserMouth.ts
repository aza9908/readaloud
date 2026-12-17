/**
 * Bookser's mouth from the real mouth pixels (rig layer «mouth», the open smile of the «Классика» picture):
 * every viseme is that same picture, stretched or squeezed from the upper lip. Pure and allocation-free,
 * so it is tested (test/lipSync.test.mjs) and cheap per frame.
 *  height: jaw drop, 0.1 (lips closed: a thin line of the lips) … 1.3 (wide open «а»);
 *  width: wider for «и», narrower for «у/о»;
 *  round: how much of the opening is clipped to an oval (о/у).
 */
import type { VoiceShape } from "@/lib/guideArticulation";

export interface MouthPose { height: number; width: number; round: number }

/** The picture's own smile: the rest pose when he is not speaking. */
export const REST_MOUTH: MouthPose = { height: 1, width: 1, round: 0 };
/** Between words: a gentle, nearly closed smile. */
export const QUIET_MOUTH: MouthPose = { height: 0.42, width: 0.96, round: 0 };

export function mouthPose(shape: VoiceShape, level: number, out: MouthPose = { height: 0, width: 0, round: 0 }): MouthPose {
  if (shape.opening === 0 && shape.seal === 0) {   // a space or punctuation inside a line: the quiet smile
    out.height = QUIET_MOUTH.height; out.width = QUIET_MOUTH.width; out.round = 0;
    return out;
  }
  const loud = Math.min(1, Math.max(0, level) * 1.5);
  const open = (1 - shape.seal) * shape.opening * (0.72 + 0.28 * loud);
  out.height = 0.1 + 1.2 * open;
  out.width = 1 + 0.12 * shape.wide - 0.4 * shape.round;
  out.round = shape.round;
  return out;
}

/** One smoothing step toward `target` (time constants: lips close in 30 ms, open in 35 ms, shape changes in 65 ms; calm
 *  when silent). Exponential with the real dt, so the frame rate does not change the motion. */
export function stepPose(pose: MouthPose, target: MouthPose, dt: number, speaking: boolean) {
  const k = (tau: number) => 1 - Math.exp(-dt / tau);
  const h = target.height < pose.height ? k(speaking ? 0.03 : 0.12) : k(speaking ? 0.035 : 0.12);
  const o = k(speaking ? 0.065 : 0.12);
  pose.height += (target.height - pose.height) * h;
  pose.width += (target.width - pose.width) * o;
  pose.round += (target.round - pose.round) * o;
}
