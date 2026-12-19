/**
 * spokenTiming.ts — how long Shyraq's lines take, and how long the app may wait for them.
 *
 * Pure, covered by test/spokenTiming.test.mjs and scripts/shyraq-lines.mjs, which checks every
 * fixed line against the time the app gives it. Owner review 2026-12-10: "иногда Шырак не
 * договаривает свои слова". The causes and their fixes live here as numbers:
 *  - a line was skipped or broken off when its synthesis took longer than a flat 5 s;
 *  - the end of a line was lost when the next sound or the microphone came right after it.
 */
import type { Language } from "./types";

/**
 * Characters per second of Shyraq's normal voice, measured on the recorded guide clips
 * (src/assets/guide, 2026-12-10: 12.9–20.4 chars/s). The slowest clip sets the rate, so an
 * estimate is never shorter than the real line.
 */
export const CHARS_PER_SECOND: Record<Language, number> = { ru: 14, kk: 13, en: 12.5 };
/** A taught word: Multilingual v2 at speed 0.75, eleven_v3 slowed to 0.8 with atempo. */
export const SLOW_CHARS_PER_SECOND = 6;
/** Breath before the first word. */
const ONSET_MS = 350;

/** Quiet added after every spoken part, so its last sound is never lost (see useGuideVoice). */
export const TAIL_PAD_MS = 250;

/** Render silence *in the same source* before the recorded hello. A future
 * start time alone lets a sleeping output route wake up on the first vowel.
 * Keep the cached clip and its mouth/caption timeline in original samples. */
export function warmGreeting(audio: AudioContext, clip: AudioBuffer) {
  const latency = Number.isFinite(audio.outputLatency) ? audio.outputLatency : 0;
  const frames = Math.ceil(clip.sampleRate * Math.min(.56, Math.max(.32, latency + .20)));
  const padded = audio.createBuffer(clip.numberOfChannels, frames + clip.length, clip.sampleRate);
  for (let ch = 0; ch < clip.numberOfChannels; ch++) {
    padded.getChannelData(ch).set(clip.getChannelData(ch), frames);
  }
  return { padded, lead: frames / clip.sampleRate };
}

/** Only the artificial silence between sentences in a single reply.
 * Always keep the full iPhone audio-route guard before the microphone opens. */
export function dialoguePadMs(text: string, mood?: string) {
  if (mood === "calm" || /[?…][!?.…»”"')]*$/u.test(text)) return TAIL_PAD_MS;
  if (mood === "gentle") return 210;
  return /![!.…»”"')]*$/u.test(text) ? 140 : 180;
}

/** Estimated time Shyraq needs to say `text`, in milliseconds, including the tail pad. */
export function spokenMs(text: string, language: Language, slow = false) {
  const letters = [...String(text ?? "").replace(/\s+/gu, " ").trim()].length;
  if (!letters) return 0;
  const rate = slow ? SLOW_CHARS_PER_SECOND : CHARS_PER_SECOND[language] ?? 12.5;
  return Math.round(ONSET_MS + (letters / rate) * 1000 + TAIL_PAD_MS);
}

/**
 * Expected synthesis time on a cache miss: about a second and a half to the first byte, then a
 * third of real time (ElevenLabs Multilingual v2 is the slowest of Shyraq's voices). A model, not a
 * measurement: the checker uses it to make sure every fixed line fits its timeout with room.
 */
export function synthesisMs(text: string, language: Language, slow = false) {
  return Math.round(1500 + spokenMs(text, language, slow) / 3);
}

/** Never wait less than this for a hint: the microphone is closed while Shyraq is about to speak. */
export const HINT_TIMEOUT_MS = 5000;
/** A longer line may take longer to make, but the microphone never waits more than this. */
export const LINE_TIMEOUT_MS = 12000;
/** A word said by syllables: one synthesis and a cut on the server. */
export const SYLLABLE_TIMEOUT_MS = 12000;
/** Page narration: never runs while the microphone listens. */
export const PATIENT_TIMEOUT_MS = 30000;
/**
 * A part after the first one is made while the earlier part plays: the microphone is already
 * paused and the child is listening, so giving up early would only break the line in the middle.
 */
export const FOLLOWING_TIMEOUT_MS = 20000;

export interface TimedPart { text: string; language: Language; slow?: boolean; patient?: boolean; syllables?: string[] }

/**
 * How long the app waits for one spoken part to be synthesised before it gives up on it. Short
 * hints keep the 5 s leash; a longer line gets time in proportion to its length (it used to be
 * skipped by the flat 5 s), up to LINE_TIMEOUT_MS.
 */
export function synthesisTimeoutMs(part: TimedPart, following = false) {
  if (part.patient) return PATIENT_TIMEOUT_MS;
  const own = part.syllables?.length ? SYLLABLE_TIMEOUT_MS
    : Math.min(LINE_TIMEOUT_MS, Math.max(HINT_TIMEOUT_MS, Math.ceil(synthesisMs(part.text, part.language, part.slow) * 1.6)));
  return following ? Math.max(own, FOLLOWING_TIMEOUT_MS) : own;
}

/**
 * A finished page turns by itself. Without a line it waits AUTO_TURN_MS; when Shyraq praised the
 * page it waits until he has finished, then AUTO_TURN_AFTER_LINE_MS more, so the praise is never
 * cut by the page turn (it used to be: the praise starts ~0.7 s after the page and lasts 2–3 s).
 */
export const AUTO_TURN_MS = 2400;
export const AUTO_TURN_AFTER_LINE_MS = 900;
/** The longest the page waits for a promised praise that has not started (a slow save): then it turns. */
export const AUTO_TURN_WAIT_LIMIT_MS = 9000;
