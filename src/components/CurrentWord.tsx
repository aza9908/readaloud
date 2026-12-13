import { useLayoutEffect, useRef } from "react";
import type { Language } from "@/lib/types";
import type { SpeechReaderApi } from "@/hooks/useSpeechReader";

/** Update in the same event as the purple word. A partial result can lead
 * the verified cursor by several words, so the reward stream is not suitable
 * for this cue. The subscription also supplies its current value on mount. */
export function CurrentWord({ words, language, subscribeFocus }: {
  language: Language;
  words: string[];
  subscribeFocus: SpeechReaderApi["subscribeFocus"];
}) {
  const prompt = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const element = prompt.current;
    if (!element) return;
    return subscribeFocus(index => {
      const word = words[index] ?? "";
      element.textContent = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    });
  }, [words, subscribeFocus]);

  return <p ref={prompt} className="reader-live-word" lang={language} />;
}
