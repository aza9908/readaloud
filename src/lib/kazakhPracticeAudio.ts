import boundaries from "../../server/deploy/kk-practice/timings.json";
import type { Language } from "./types";

// Only the bundled Azhar catalogue supplies paths and cut points. Never fold
// similar letters (і/и/ы, ң/н), transliterate, or accept a partial word.
const takes = new Map(Object.entries(boundaries).map(([split, ends]) => {
  const word = split.replace(/·/gu, "");
  // In this 1.26 s take the old card split the first а and the н in тан.
  // Keep both before their pauses and give the second р to рып. Apply the
  // correction only to this exact timing revision, never to a replacement.
  const cuts = split === "жа·рық·тан·ды·рып·ты" && ends.join() === "241,451,632,755,951,1260"
    ? [306, 451, 686, 748, 951, 1260] : ends;
  return [word, { path: "/server/deploy/kk-practice/" + word + ".mp3", split, ends: cuts }];
}));
type Part = {
  language: Language; text: string; slow?: boolean; practice?: boolean; patient?: boolean; mood?: string;
  syllables?: string[]; follow?: (word: number) => void;
};

export function kazakhPracticeTake(part: Part) {
  // The reading screen attaches a caption callback even to the first example.
  // Only a marked practice card can bypass the normal narration guard.
  if (part.language !== "kk" || part.patient || part.mood || (part.follow && !part.slow && !part.practice)) return;
  const word = part.text.normalize("NFC").replace(/[‐‑]/gu, "-").toLowerCase();
  const take = takes.get(word);
  if (!take || (part.syllables?.length && part.syllables.join("·") !== take.split)) return;
  return take;
}

/** First model the intact word. The word button still requests a slower replay. */
export function modelWord(language: Language, text: string) {
  return { language, text, practice: true, slow: !kazakhPracticeTake({ language, text }) };
}

/**
 * Slow a teaching replay without dropping the pitch or stretching unvoiced
 * consonants. Insert a short overlap only where two voiced windows match.
 * Bound the work even on a 96 kHz output route by sampling correlation at 8 kHz.
 */
function lengthenVoiced(x: Float32Array, rate: number) {
  const ms = (n: number) => Math.round(n * rate / 1000);
  const step = Math.max(1, Math.floor(rate / 8000));
  const hop = ms(24), overlap = ms(10), min = ms(6), max = ms(11);
  const y = new Float32Array(x.length + Math.ceil(x.length / hop) * max);
  let read = 0, write = 0;
  for (let at = ms(6); at + overlap + max < x.length; at += hop) {
    let shift = 0, best = .67;
    for (let lag = min; lag <= max; lag++) {
      let energy = 0, cross = 0;
      for (let j = at; j < at + overlap; j += step) {
        const a = x[j], b = x[j + lag];
        energy += a * a + b * b;
        cross += 2 * a * b;
      }
      if (energy > .04 && cross > best * energy) { shift = lag; best = cross / energy; }
    }
    if (!shift) continue;
    y.set(x.subarray(read, at + shift), write);
    write += at + shift - read;
    for (let j = 0; j < overlap; j++) {
      const w = j / (overlap - 1);
      y[write++] = x[at + shift + j] * (1 - w) + x[at + j] * w;
    }
    read = at + overlap;
  }
  y.set(x.subarray(read), write);
  return y.subarray(0, write + x.length - read);
}

/** Apply the reviewed syllable boundaries to this same mono recording. Keep
 * the complete final sound even if the decoder adds a few padding samples. */
export function practiceReplay(x: Float32Array, rate: number, ends: number[], split: boolean) {
  const stops = split ? ends.slice(0, -1).map(ms => Math.round(ms * rate / 1000)) : [];
  const gap = Math.round(rate * .3);
  const parts = [...stops, x.length].map((end, i) => {
    const piece = lengthenVoiced(x.subarray(stops[i - 1] ?? 0, end), rate);
    const fade = Math.min(Math.floor(piece.length / 2), Math.round(rate * .005));
    for (let j = 0; j < fade; j++) {
      if (i > 0) piece[j] *= j / fade;
      if (i < stops.length) piece[piece.length - 1 - j] *= j / fade;
    }
    return piece;
  });
  if (parts.length === 1) return parts[0];
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, gap * stops.length));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length + gap; }
  return out;
}
