import { useCallback, useEffect, useRef, useState } from "react";
import type { useGuideVoice, VoiceOutcome } from "@/hooks/useGuideVoice";
import { IDLE_DELAY_MS, idleMaySpeak } from "@/lib/firstRun";
import { coachLine } from "@/lib/shyraqLines";
import type { Language } from "@/lib/types";

export type GuideVoice = ReturnType<typeof useGuideVoice>;
export interface SpokenLine { text: string; language: Language; key: number }

/**
 * One line Shyraq says in his bubble, lit word by word as on the landing screen. The words are
 * toggled on the caption's spans directly (see SpokenCaption), so the screen never re-renders
 * per word. Without voice (turned off, or unavailable) the whole line simply shows.
 */
export function useSpokenLine(voice: GuideVoice) {
  const caption = useRef<HTMLParagraphElement>(null);
  const [line, setLine] = useState<SpokenLine | null>(null);
  const run = useRef(0);
  const { activate, speak, stop } = voice;

  const follow = useCallback((index: number | null) => {
    const box = caption.current;
    if (!box) return;
    box.querySelector(".word-narrated")?.classList.remove("word-narrated");
    box.querySelectorAll<HTMLElement>("[data-k]").forEach(span =>
      span.classList.toggle("word-said", index !== null && Number(span.dataset.k) < index));
    if (index === null) return;
    box.dataset.live = "";
    const word = box.querySelector(`[data-k="${index}"]`);
    word?.classList.add("word-narrated");
    const phrase = word?.parentElement;
    if (phrase && !phrase.hasAttribute("data-on")) {
      box.querySelector("[data-on]")?.removeAttribute("data-on");
      phrase.setAttribute("data-on", "");
    }
  }, []);

  /**
   * Show the line and, when `voiced`, say it. Resolves when he has finished (or could not speak).
   * automatic (idle lines): waits for a line Shyraq is still saying instead of cutting it.
   */
  const say = useCallback(async (text: string, language: Language, voiced: boolean, automatic = false): Promise<VoiceOutcome> => {
    const id = ++run.current;
    setLine({ text, language, key: id });
    if (!voiced) return "unavailable";
    activate();
    // Let the caption render before the first word lights up.
    await new Promise(resolve => requestAnimationFrame(resolve));
    if (run.current !== id) return "stopped";
    if (caption.current) caption.current.dataset.live = "";
    const outcome = await speak([{ ...coachLine(language, text, automatic ? "prompt" : "welcome"), follow }], { automatic, introduction: !automatic });
    if (run.current === id) {
      follow(null);
      // Spoken: the whole line stays readable in the bubble.
      delete caption.current?.dataset.live;
    }
    return outcome;
  }, [activate, speak, follow]);

  const clear = useCallback(() => {
    run.current++;
    stop();
    setLine(null);
  }, [stop]);

  return { caption, line, say, clear };
}

const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Calls `speak` once per visit after IDLE_DELAY_MS without a tap, key or scroll. No React state
 * ticks: one timer, re-armed by activity. If the moment is wrong (a dialog is open, a sound is
 * playing, the tab is hidden) it waits for the next quiet stretch instead of giving up.
 */
export function useIdleNudge(enabled: boolean, playing: () => boolean, speak: () => void, delay = IDLE_DELAY_MS) {
  const spoken = useRef(false);
  const latest = useRef({ playing, speak });
  latest.current = { playing, speak };
  useEffect(() => {
    if (!enabled || spoken.current) return;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      if (!spoken.current) timer = window.setTimeout(fire, delay);
    };
    const fire = () => {
      const ok = idleMaySpeak({
        spokenThisVisit: spoken.current,
        playing: latest.current.playing(),
        dialogOpen: !!document.querySelector('[role="dialog"], [role="alertdialog"]'),
        hidden: document.hidden,
      });
      if (!ok) { arm(); return; }
      spoken.current = true;
      detach();
      latest.current.speak();
    };
    const detach = () => ACTIVITY.forEach(type => window.removeEventListener(type, arm, true));
    ACTIVITY.forEach(type => window.addEventListener(type, arm, { capture: true, passive: true }));
    arm();
    return () => { window.clearTimeout(timer); detach(); };
  }, [enabled, delay]);
}
