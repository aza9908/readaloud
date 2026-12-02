/**
 * KaraokeText — word spans highlighted by direct DOM class toggling
 * from useSpeechReader. Memoized: re-renders only on page turn or
 * font-size change; the 1-second progress tick costs ~0 here.
 */
import { memo, useRef, useState, type KeyboardEvent } from "react";
import { Volume2 } from "lucide-react";
import type { Language } from "@/lib/types";

const wordHelp = {
  ru: "Нажми на слово, чтобы услышать его",
  kk: "Айтылуын тыңдау үшін сөзді бас",
  en: "Tap a word to hear it",
};

interface KaraokeTextProps {
  words: string[];
  paragraphSizes?: number[];
  registerWordEl: (index: number, el: HTMLElement | null) => void;
  fontSizePx: number;
  language: Language;
  onWord?: (index: number) => void;
  spokenIndex: number | null;
}

function KaraokeTextInner({ words, paragraphSizes, registerWordEl, fontSizePx, language, onWord, spokenIndex }: KaraokeTextProps) {
  const sizes = paragraphSizes?.length ? paragraphSizes : [words.length];
  const firstWord = words.findIndex(word => /[\p{L}\p{N}]/u.test(word));
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const passage = useRef<HTMLDivElement>(null);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(passage.current?.querySelectorAll<HTMLButtonElement>(".word-play") ?? []);
    const index = buttons.indexOf(event.currentTarget);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      index + (event.key === "ArrowRight" ? 1 : -1);
    event.preventDefault();
    buttons[next]?.focus();
  }

  let cursor = 0;
  return (
    <div className="select-none" ref={passage}>
      {onWord && <div className="word-audio-hint"><Volume2 size={15} aria-hidden="true" />{wordHelp[language]}</div>}
      {sizes.map((size, pIdx) => {
        const base = cursor;
        const slice = words.slice(cursor, cursor + size);
        cursor += size;
        return (
          <p key={pIdx} className="leading-loose mb-6" style={{ fontSize: fontSizePx }}>
            {slice.map((word, i) => {
              const wordIndex = base + i;
              const props = {
                ref: (element: HTMLElement | null) => registerWordEl(wordIndex, element),
                "data-word-index": wordIndex,
              };
              const playable = onWord && /[\p{L}\p{N}]/u.test(word);
              return (
                <span key={wordIndex}>
                  {playable ? <button {...props} type="button" className="karaoke-word word-pending word-play"
                    tabIndex={(focusedIndex ?? firstWord) === wordIndex ? 0 : -1}
                    data-pronouncing={spokenIndex === wordIndex ? "true" : undefined}
                    onFocus={() => setFocusedIndex(wordIndex)} onKeyDown={moveFocus} onClick={() => onWord(wordIndex)}>
                    {word}
                  </button> : <span {...props} className="karaoke-word word-pending">{word}</span>}{" "}
                </span>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}

export const KaraokeText = memo(KaraokeTextInner);
