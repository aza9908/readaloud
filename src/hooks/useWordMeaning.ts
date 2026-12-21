import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GlossaryTarget } from "@/components/GlossaryBubble";
import { glossaryFor, glossaryIndex, type GlossaryEntry } from "@/lib/glossary";
import { materials } from "@/lib/publicReading";
import { localMeaning, lookupWord, meaningFromReply } from "@/lib/wordMeaning";
import type { Book } from "@/lib/types";

export function useWordMeaning(book: Book | null | undefined, page: number, words: string[]) {
  const entries = useMemo(() => glossaryIndex(book ? glossaryFor(book) : []), [book]);
  const glossKeys = useMemo(() => new Set(entries.keys()), [entries]);
  const [gloss, setGloss] = useState<GlossaryTarget | null>(null);
  const cache = useRef(new Map<string, GlossaryEntry>());
  const closeGloss = useCallback(() => setGloss(null), []);
  useEffect(closeGloss, [book?.id, page, closeGloss]);
  const language = book?.language;

  const openGloss = useCallback((index: number, anchor: HTMLElement) => {
    if (!language) return;
    const word = lookupWord(words[index] ?? "");
    if (!word) return;
    const entry = localMeaning(word, language, entries) ?? cache.current.get(language + ":" + word);
    setGloss({ index, word, entry, anchor });
  }, [entries, language, words]);

  useEffect(() => {
    if (!language || !gloss || gloss.entry || gloss.error) return;
    const { word } = gloss;
    const fail = (error: "failed" | "limited") => setGloss(current => current === gloss ? { ...current, error } : current);
    const request = new AbortController();
    // A quick second tap cancels the first before it uses the family's daily allowance.
    const timer = window.setTimeout(async () => {
      const timeout = window.setTimeout(() => request.abort(), 15000);
      try {
        const reply = { answer: await materials.definition(language,word) };
        if (request.signal.aborted) { fail("failed"); return; }
        const entry = meaningFromReply(word, language, reply);
        if (!entry) { fail("failed"); return; }
        cache.current.set(language + ":" + word, entry);
        setGloss(current => current === gloss ? { ...current, entry } : current);
      } catch (error) {
        fail((error as { code?: string })?.code === "chat-limit" ? "limited" : "failed");
      } finally {
        window.clearTimeout(timeout);
      }
    }, 140);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [gloss, language]);

  return { glossKeys, gloss, openGloss, closeGloss };
}
