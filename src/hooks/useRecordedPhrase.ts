import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { recordSegment, recordingFormat, type RecordedSegment } from "@/lib/recordSegment";
import { canRecordWave, prepareWaveRecorder, recordWave } from "@/lib/recordWave";

type Stage = "idle" | "requesting" | "recording" | "transcribing";
interface Capture {
  stop: AbortController;
  request: AbortController;
  stream?: MediaStream;
  context?: AudioContext;
}

export const phraseRecordingAvailable = () => Boolean(recordingFormat() || canRecordWave());

export function useRecordedPhrase<T>(enabled: boolean, profileId: string, pageKey: string, maxSeconds: number,
  process: (segment: RecordedSegment, signal: AbortSignal) => Promise<T>, onResult: (value: T, elapsedMs: number) => void, onNotice: (message: string) => void) {
  const [stage, setStage] = useState<Stage>("idle");
  const active = useRef<Capture | null>(null);
  const preferWave = useRef(false);
  const cancel = useCallback(() => {
    const capture = active.current;
    active.current = null;
    capture?.stop.abort();
    capture?.request.abort();
    capture?.stream?.getTracks().forEach(track => track.stop());
    void capture?.context?.close().catch(() => {});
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
    const context = preferWave.current || !recordingFormat() ? prepareWaveRecorder() : undefined;
    const capture: Capture = { stop: new AbortController(), request: new AbortController(), context };
    active.current = capture;
    setStage("requesting");
    try {
      capture.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (active.current !== capture) return;
      setStage("recording");
      const segment = context
        ? await recordWave(context, capture.stream, maxSeconds, capture.stop.signal)
        : await recordSegment(capture.stream, maxSeconds, capture.stop.signal);
      capture.stream.getTracks().forEach(track => track.stop());
      if (active.current !== capture) return;
      if (!segment) {
        if (canRecordWave()) preferWave.current = !context;
        onNotice("Не удалось записать фразу. Попробуй ещё раз."); return;
      }
      setStage("transcribing");
      const timeout = window.setTimeout(() => capture.request.abort(), 30000);
      let value: T;
      try { value = await process(segment, capture.request.signal); }
      finally { window.clearTimeout(timeout); }
      if (active.current !== capture) return;
      onResult(value, Math.round(segment.durationSec * 1000));
    } catch (error) {
      if (active.current !== capture) return;
      const code = (error as { code?: string }).code;
      if (code === "invalid-argument" && !context && canRecordWave()) preferWave.current = true;
      if ((error as Error).name === "NotAllowedError") onNotice("Разреши доступ к микрофону, чтобы записать фразу.");
      else if (code === "failed-precondition") onNotice("Выбери слово с буквами.");
      else if (code === "resource-exhausted") onNotice("Время для записи фраз в этом месяце закончилось.");
      else if (code === "busy") onNotice("Распознавание занято. Попробуй через несколько секунд.");
      else if (code === "unauthenticated") onNotice("Обнови страницу, чтобы продолжить чтение.");
      else onNotice("Не удалось распознать фразу. Можно попробовать ещё раз.");
    } finally {
      capture.stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== "closed") void context.close().catch(() => {});
      if (active.current === capture) { active.current = null; setStage("idle"); }
    }
  };
  return { stage, toggle, cancel };
}
