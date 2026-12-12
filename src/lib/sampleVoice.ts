import { alignedWordStarts } from "./karaokeTiming";
import type { Language } from "./types";
import lines from "./guideLines.json";
import ru from "@/assets/guide/ru-introHelp.mp3";
import kk from "@/assets/guide/kk-introHelp.mp3";
import en from "@/assets/guide/en-introHelp.mp3";
import russian from "@/assets/guide/ru-introHelp.timing.json";
import kazakh from "@/assets/guide/kk-introHelp.timing.json";

const recordings = { ru, kk, en };
// English has no provider alignment. Approximate starts from the token times of an offline
// GigaAM pass over en-introHelp, adjusted to the recording's pauses. No microphone audio.
const english = [.04, .33, .52, .61, 1.01, 1.2, 1.43, 1.55, 2.39, 2.55, 2.76, 2.98, 3.34,
  4.08, 4.29, 4.5, 4.59, 4.99, 5.16, 5.4, 5.65, 5.79, 6.01];

export function sampleVoice(language: Language) {
  const text = lines[language].introHelp;
  const words = text.split(/\s+/u);
  const starts = language === "en" ? english : alignedWordStarts(text,
    (language === "ru" ? russian : kazakh) as [string, number, number][]);
  if (!starts || starts.length !== words.length) throw new Error("Mismatched introHelp recording");
  return { words, starts, url: recordings[language] };
}
