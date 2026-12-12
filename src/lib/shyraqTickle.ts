import { laughDuration } from "./flameResponse";
import type { Language } from "./types";
import { mouthAt, restingMouth } from "./guideArticulation";
import ruGiggle from "../assets/companions/shyraq-ru-giggle.mp3";
import kkGiggle from "../assets/companions/shyraq-kk-giggle.mp3";
import enGiggle from "../assets/companions/shyraq-en-giggle.mp3";

// Each laugh and its spoken response share a single playback clock. One
// user gesture suffices on iOS and no speech service is called on hover.
export const tickleClips = {
  ru: ruGiggle, kk: kkGiggle, en: enGiggle,
} as const;

const wide = { round: 0, wide: 1, opening: .6, seal: 0 };
const open = { round: .14, wide: .46, opening: 1, seal: 0 };
const round = { round: 1, wide: 0, opening: .85, seal: 0 };
const soft = { round: .1, wide: .18, opening: .23, seal: 0 };
const closed = { ...restingMouth, seal: 1 };
const tracks = {
  ru: [ // Перестань!
    { start: 1.25, end: 1.30, shape: closed }, { start: 1.30, end: 1.37, shape: wide },
    { start: 1.37, end: 1.4, shape: soft }, { start: 1.4, end: 1.48, shape: wide },
    { start: 1.48, end: 1.60, shape: soft }, { start: 1.60, end: 1.77, shape: open },
    { start: 1.77, end: 1.86, shape: soft },
  ],
  kk: [ // Қойшы!
    { start: .94, end: 1.01, shape: soft }, { start: 1.01, end: 1.19, shape: round },
    { start: 1.19, end: 1.31, shape: soft }, { start: 1.31, end: 1.49, shape: wide },
  ],
  en: [ // Stop it!
    { start: 1.30, end: 1.55, shape: soft }, { start: 1.55, end: 1.75, shape: open },
    { start: 1.75, end: 1.81, shape: closed }, { start: 1.81, end: 2.11, shape: wide },
    { start: 2.11, end: 2.31, shape: soft },
  ],
};

export function tickleReply(language: Language, time: number) {
  if (time < laughDuration(language)) return;
  const shape = mouthAt(tracks[language], time);
  return { shape, level: shape === restingMouth ? 0 : .36 + .36 * shape.opening };
}
