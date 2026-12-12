import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useForRecording } from "@/lib/audioSession";
import { recordSegment, recordingFormat, type RecordedSegment } from "@/lib/recordSegment";
import { canRecordWave, prepareWaveRecorder, recordWave } from "@/lib/recordWave";
import { VoiceCapture, VoiceCaptureError, type VoiceObserver } from "@/lib/voiceCapture";

type Stage = "idle" | "requesting" | "recording" | "transcribing";
interface Capture {
  stop: AbortController;
  request: AbortController;
  stream?: MediaStream;
  context?: AudioContext;
  voice?: VoiceCapture;
  /** This capture switched the page's audio session to recording (iPhone). */
  session?: boolean;
}

/** Why a recording gave no result, so a sheet can say it in its own language. */
export type RecordingProblem = "record" | "microphone" | "word" | "budget" | "busy" | "session" | "recognize";
const notices: Record<RecordingProblem, string> = {
  record: "Не удалось записать фразу. Попробуй ещё раз.",
  microphone: "Разреши доступ к микрофону, чтобы записать фразу.",
  word: "Выбери слово с буквами.",
  budget: "Время для записи фраз в этом месяце закончилось.",
  busy: "Распознавание занято. Попробуй через несколько секунд.",
  session: "Обнови страницу, чтобы продолжить чтение.",
  recognize: "Не удалось распознать фразу. Можно попробовать ещё раз.",
};

export interface RecordingOptions {
  /**
   * Close the microphone on its own once the child stops speaking, after this many seconds of
   * quiet. A second tap still ends the recording at once. Without it the recording runs until
   * the second tap or `maxSeconds`.
   */
  endSilence?: number;
  /** Live microphone level 0..1 while the microphone hears on its own. Set a style with it, never React state. */
  onLevel?: (level: number, speaking: boolean) => void;
  observe?: VoiceObserver;
}

export const phraseRecordingAvailable = () => Boolean(recordingFormat() || canRecordWave());

export function useRecordedPhrase<T>(enabled: boolean, profileId: string, pageKey: string, maxSeconds: number,
  process: (segment: RecordedSegment, signal: AbortSignal) => Promise<T>, onResult: (value: T, elapsedMs: number) => void,
  onNotice: (message: string, problem: RecordingProblem) => void, options: RecordingOptions = {}) {
  const [stage, setStage] = useState<Stage>("idle");
  const active = useRef<Capture | null>(null);
  const preferWave = useRef(false);
  /** The self-closing recorder got no sound on this device: use the plain recorder from now on. */
  const plainOnly = useRef(false);
  const release = (capture: Capture | null | undefined) => {
    if (!capture) return;
    capture.voice?.close();
    capture.stream?.getTracks().forEach(track => track.stop());
    if (capture.session) { capture.session = false; useForRecording(false, "phrase"); }
    if (capture.context && capture.context.state !== "closed") void capture.context.close().catch(() => {});
  };
  const cancel = useCallback(() => {
    const capture = active.current;
    active.current = null;
    capture?.stop.abort();
    capture?.request.abort();
    release(capture);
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
    const notify = (problem: RecordingProblem) => onNotice(notices[problem], problem);
    // Everything that starts sound is created here, inside the tap (Safari).
    const voice = options.endSilence && !plainOnly.current ? VoiceCapture.begin() ?? undefined : undefined;
    const context = !voice && (preferWave.current || !recordingFormat()) ? prepareWaveRecorder() : undefined;
    const capture: Capture = { stop: new AbortController(), request: new AbortController(), context, voice };
    active.current = capture;
    setStage("requesting");
    try {
      let segment: RecordedSegment | null;
      if (voice) {
        await voice.open();
        if (active.current !== capture) return;
        setStage("recording");
        const turn = await voice.listen({ waitForSpeech: maxSeconds, endSilence: options.endSilence!, maxSeconds }, capture.stop.signal, options.onLevel, options.observe);
        voice.close();
        if (active.current !== capture) return;
        if (turn.noInput) plainOnly.current = true;
        segment = turn.segment;
      } else {
        // iPhone: the audio session must allow recording before the microphone opens. Without this
        // the session stayed "playback" (set for Shyraq's voice) and the clip came back silent.
        capture.session = true;
        useForRecording(true, "phrase");
        capture.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (active.current !== capture) return;
        setStage("recording");
        segment = context
          ? await recordWave(context, capture.stream, maxSeconds, capture.stop.signal)
          : await recordSegment(capture.stream, maxSeconds, capture.stop.signal);
        capture.stream.getTracks().forEach(track => track.stop());
        if (active.current !== capture) return;
        if (!segment && canRecordWave()) preferWave.current = !context;
      }
      if (!segment) { notify("record"); return; }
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
      if (error instanceof VoiceCaptureError) {
        // Sound would not start: the plain recorder may still work on this device.
        if (error.reason !== "denied") plainOnly.current = true;
        notify(error.reason === "denied" ? "microphone" : "record");
        return;
      }
      if (code === "invalid-argument" && !context && !voice && canRecordWave()) preferWave.current = true;
      if ((error as Error).name === "NotAllowedError") notify("microphone");
      else if (code === "failed-precondition") notify("word");
      else if (code === "resource-exhausted") notify("budget");
      else if (code === "busy") notify("busy");
      else if (code === "unauthenticated") notify("session");
      else notify("recognize");
    } finally {
      release(capture);
      if (active.current === capture) { active.current = null; setStage("idle"); }
    }
  };
  return { stage, toggle, cancel };
}
