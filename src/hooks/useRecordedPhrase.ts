import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { recordSegment, type RecordedSegment } from "@/lib/recordSegment";

type Stage = "idle" | "requesting" | "recording" | "transcribing";
interface Capture {
  stop: AbortController;
  stream?: MediaStream;
}

export function useRecordedPhrase<T>(enabled: boolean, profileId: string, pageKey: string, maxSeconds: number,
  process: (segment: RecordedSegment) => Promise<T>, onResult: (value: T, elapsedMs: number) => void, onNotice: (message: string) => void) {
  const [stage, setStage] = useState<Stage>("idle");
  const active = useRef<Capture | null>(null);
  const cancel = useCallback(() => {
    const capture = active.current;
    active.current = null;
    capture?.stop.abort();
    capture?.stream?.getTracks().forEach(track => track.stop());
    setStage("idle");
  }, []);

  useLayoutEffect(() => {
    const onVisibility = () => { if (document.hidden) cancel(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { document.removeEventListener("visibilitychange", onVisibility); cancel(); };
  }, [enabled, profileId, pageKey, cancel]);

  const toggle = async () => {
    if (!enabled) return;
    if (active.current) {
      if (stage === "recording") active.current.stop.abort();
      return;
    }
    const capture: Capture = { stop: new AbortController() };
    active.current = capture;
    setStage("requesting");
    try {
      capture.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (active.current !== capture) return;
      setStage("recording");
      const segment = await recordSegment(capture.stream, maxSeconds, capture.stop.signal);
      capture.stream.getTracks().forEach(track => track.stop());
      if (active.current !== capture) return;
      if (!segment) { onNotice("Не удалось записать фразу. Попробуй ещё раз."); return; }
      setStage("transcribing");
      const value = await process(segment);
      if (active.current !== capture) return;
      onResult(value, Math.round(segment.durationSec * 1000));
    } catch (error) {
      if (active.current !== capture) return;
      const code = (error as { code?: string; name?: string }).code;
      if ((error as Error).name === "NotAllowedError") onNotice("Разреши доступ к микрофону, чтобы записать фразу.");
      else if (code === "functions/failed-precondition") onNotice("Открой слово с буквами в активном занятии.");
      else if (code === "functions/resource-exhausted") onNotice("Семейное время для записи фраз в этом месяце закончилось.");
      else if (code === "functions/permission-denied") onNotice("Настройку для этого читателя можно проверить в родительском дашборде.");
      else onNotice("Не удалось распознать фразу. Можно попробовать ещё раз.");
    } finally {
      capture.stream?.getTracks().forEach(track => track.stop());
      if (active.current === capture) { active.current = null; setStage("idle"); }
    }
  };
  return { stage, toggle, cancel };
}
