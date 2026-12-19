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
    { start: 0.77, end: 0.82, shape: closed }, { start: 0.82, end: 0.89, shape: wide },
    { start: 0.89, end: 0.92, shape: soft }, { start: 0.92, end: 1.00, shape: wide },
    { start: 1.00, end: 1.12, shape: soft }, { start: 1.12, end: 1.29, shape: open },
    { start: 1.29, end: 1.38, shape: soft },
  ],
  kk: [ // Қойшы!
    { start: 0.77, end: 0.84, shape: soft }, { start: 0.84, end: 1.02, shape: round },
    { start: 1.02, end: 1.14, shape: soft }, { start: 1.14, end: 1.32, shape: wide },
  ],
  en: [ // Stop it!
    { start: 0.82, end: 1.07, shape: soft }, { start: 1.07, end: 1.27, shape: open },
    { start: 1.27, end: 1.33, shape: closed }, { start: 1.33, end: 1.63, shape: wide },
    { start: 1.63, end: 1.83, shape: soft },
  ],
};

export function tickleReply(language: Language, time: number) {
  if (time < laughDuration(language)) return;
  const shape = mouthAt(tracks[language], time);
  return { shape, level: shape === restingMouth ? 0 : .36 + .36 * shape.opening };
}
