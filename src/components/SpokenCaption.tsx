import { forwardRef, useMemo } from "react";
import { bubblePhrases } from "@/lib/shyraqLines";
import type { SpokenLine } from "@/hooks/useSpokenLine";

/**
 * Shyraq's words in his bubble, cut into short phrases. While he speaks (data-live, set by
 * useSpokenLine) only the phrase being said is on screen and the word he says is lit; before
 * and after, the whole line reads normally.
 */
export const SpokenCaption = forwardRef<HTMLParagraphElement, { line: SpokenLine; className?: string }>(
  function SpokenCaption({ line, className = "" }, ref) {
    const phrases = useMemo(() => bubblePhrases(line.text), [line.text]);
    return <p ref={ref} key={line.key} className={`guide-karaoke spoken-caption ${className}`} lang={line.language} aria-live="polite">
      {phrases.map((phrase, order) => <span key={order} className="guide-phrase" data-on={order === 0 ? "" : undefined}>
        {phrase.map(({ word, index }) => <span key={index} data-k={index}>{word} </span>)}
      </span>)}
    </p>;
  });
