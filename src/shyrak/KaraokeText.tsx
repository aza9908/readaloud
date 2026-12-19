/**
 * KaraokeText — word spans highlighted by direct DOM class toggling
 * from useSpeechReader. Memoized: re-renders only on page turn or
 * font-size change; the 1-second progress tick costs ~0 here.
 *
 * Every word is shown whole, as the book prints it, for every age and language (owner,
 * 2026-12-17: no syllable splitting on the page). Glossary marks live on the one word element:
 * the element, its data-word-index and its text are exactly what the cursor and the recogniser
 * use. They are derived once per page in a memo, never per speech event.
 */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Volume2 } from "lucide-react";
import type { Language } from "@/lib/types";
import { glossaryKey } from "@/lib/glossary";
import { WORD_HELP_COPY } from "@/lib/readerCopy";

const wordHelp = WORD_HELP_COPY;

interface KaraokeTextProps {
  words: string[];
  paragraphSizes?: number[];
  registerWordEl: (index: number, el: HTMLElement | null) => void;
  fontSizePx: number;
  language: Language;
  guideLanguage: Language;
  onWord?: (index: number) => void;
  onHoverWord?: (index: number) => void;
  spokenIndex: number | null;
  /** Comparison keys (glossaryKey) of the words that have a meaning in the book's glossary. */
  glossary?: ReadonlySet<string>;
  /** Open any word's meaning. Only the book's selected words get an underline. */
  onGloss?: (index: number, element: HTMLElement) => void;
}

function KaraokeTextInner({ words, paragraphSizes, registerWordEl, fontSizePx, guideLanguage, onWord, onHoverWord, spokenIndex, glossary, onGloss }: KaraokeTextProps) {
  const sizes = paragraphSizes?.length ? paragraphSizes : [words.length];
  const firstWord = words.findIndex(word => onWord ? /[\p{L}\p{N}]/u.test(word) : /\p{L}/u.test(word));
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const passage = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(hoverTimer.current), [onHoverWord, words]);

  function queueWord(event: PointerEvent<HTMLButtonElement>, index: number) {
    window.clearTimeout(hoverTimer.current);
    if (!onHoverWord || event.pointerType !== "mouse" || event.buttons ||
        !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    hoverTimer.current = window.setTimeout(() => {
      if (!document.hidden) onHoverWord(index);
    }, 420);
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(passage.current?.querySelectorAll<HTMLButtonElement>(".word-play") ?? []);
    const index = buttons.indexOf(event.currentTarget);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      index + (event.key === "ArrowRight" ? 1 : -1);
    event.preventDefault();
    buttons[next]?.focus();
  }

  const glossed = useMemo(() => words.map(word => !!glossary?.size && glossary.has(glossaryKey(word))), [words, glossary]);

  let cursor = 0;
  return (
    <div className="select-none" ref={passage} data-hover-audio={onHoverWord ? "" : undefined}>
      {onWord && <div className="word-audio-hint" lang={guideLanguage}><Volume2 size={15} aria-hidden="true" />
        <span className="word-tap-hint">{wordHelp[guideLanguage].tap}</span>
        <span className="word-hover-hint">{wordHelp[guideLanguage].hover}</span>
      </div>}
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
              const gloss = !!onGloss && /\p{L}/u.test(word);
              const playable = gloss || (onWord && /[\p{L}\p{N}]/u.test(word));
              const classes = "karaoke-word word-pending" + (gloss && glossed[wordIndex] ? " word-gloss" : "");
              return (
                <span key={wordIndex}>
                  {playable ? <button {...props} type="button" className={classes + " word-play"}
                    tabIndex={(focusedIndex ?? firstWord) === wordIndex ? 0 : -1}
                    aria-haspopup={gloss ? "dialog" : undefined}
                    data-gloss={gloss ? "" : undefined}
                    data-pronouncing={spokenIndex === wordIndex ? "true" : undefined}
                    onFocus={() => setFocusedIndex(wordIndex)} onKeyDown={moveFocus}
                    onPointerEnter={event => queueWord(event, wordIndex)}
                    onPointerLeave={() => window.clearTimeout(hoverTimer.current)}
                    onPointerDown={() => window.clearTimeout(hoverTimer.current)}
                    onClick={event => {
                      window.clearTimeout(hoverTimer.current);
                      if (gloss) onGloss!(wordIndex, event.currentTarget);
                      onWord?.(wordIndex);
                    }}>
                    {word}
                  </button> : <span {...props} className={classes}>{word}</span>}{" "}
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
