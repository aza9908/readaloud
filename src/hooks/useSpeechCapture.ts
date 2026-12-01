import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceSpeech } from "@/lib/deviceSpeech";

interface NativeSpeech {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}

type Stage = "idle" | "model" | "microphone" | "listening" | "finishing";
type Problem = "quiet" | "permission" | "model" | "microphone" | "service";
interface CaptureAttempt { native?: NativeSpeech; ended?: () => void; timer?: number; onDevice: boolean }
type BrowserVoice = Window & { SpeechRecognition?: new () => NativeSpeech; webkitSpeechRecognition?: new () => NativeSpeech };
const join = (...parts: string[]) => parts.filter(Boolean).join(" ").trim();

/** A retelling is open-ended. Its microphone never feeds the book's word cursor. */
export function useSpeechCapture(lang: string, device: DeviceSpeech | null) {
  const browser = window as BrowserVoice;
  const Native = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [stage, setStage] = useState<Stage>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [text, setText] = useState("");
  const words = useRef({ final: "", interim: "" });
  const run = useRef<CaptureAttempt | null>(null);

  const cancel = useCallback(() => {
    const old = run.current;
    run.current = null;
    if (!old) return;
    clearTimeout(old.timer);
    if (old.onDevice) device?.stop();
    if (old.native) {
      old.native.onstart = old.native.onresult = old.native.onend = old.native.onerror = null;
      try { if (old.native.abort) old.native.abort(); else old.native.stop(); } catch { /* Already closed. */ }
    }
    old.ended?.();
  }, [device]);

  const pause = useCallback(() => { cancel(); setProblem(null); setStage("idle"); }, [cancel]);

  useEffect(() => {
    const hide = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pause);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", pause); cancel(); };
  }, [cancel, pause]);

  function start(preferNative = false) {
    if (run.current) return;
    const onDevice = !!device && !preferNative;
    const attempt: CaptureAttempt = { onDevice };
    run.current = attempt;
    const prior = join(words.current.final, words.current.interim);
    words.current = { final: prior, interim: "" };
    setProblem(null);
    setStage("microphone");
    const current = () => run.current === attempt;
    const fail = (why: Problem) => { if (current()) { cancel(); setStage("idle"); setProblem(why); } };
    const update = (final: string, interim: string) => {
      if (!current()) return;
      words.current = { final, interim };
      setText(join(final, interim));
    };
    if (onDevice && device) {
      void device.start({
        stage: s => { if (current()) setStage(s); },
        listening: () => { if (current()) setStage("listening"); },
        transcript: (value, final) => {
          const last = words.current;
          // A flush can return an empty endpoint after a real partial hypothesis.
          if (final) update(join(last.final, value.trim() || last.interim), "");
          else update(last.final, value.trim());
        },
        failed: (_message, reason) => fail(reason ?? "microphone"),
      });
      return;
    }
    if (!Native) { fail("service"); return; }
    try {
      const native = new Native();
      attempt.native = native;
      native.lang = lang;
      native.continuous = true;
      native.interimResults = true;
      native.onstart = () => { if (current()) { clearTimeout(attempt.timer); setStage("listening"); } };
      native.onresult = event => {
        const finals: string[] = [], partials: string[] = [];
        for (const r of Array.from(event.results)) (r.isFinal ? finals : partials).push(r[0].transcript.trim());
        update(join(prior, ...finals), join(...partials));
      };
      native.onerror = e => fail(e.error === "not-allowed" || e.error === "service-not-allowed" ? "permission" : e.error === "no-speech" ? "quiet" : "service");
      native.onend = () => {
        if (!current()) return;
        clearTimeout(attempt.timer); attempt.ended?.(); run.current = null; setStage("idle");
        if (!join(words.current.final, words.current.interim)) setProblem("quiet");
      };
      attempt.timer = window.setTimeout(() => fail("service"), 10000);
      native.start();
    } catch { fail("service"); }
  }

  async function finish(): Promise<string> {
    const attempt = run.current;
    if (attempt) {
      setStage("finishing");
      if (attempt.onDevice) await device?.finish();
      else if (attempt.native) await new Promise<void>(resolve => {
        attempt.ended = resolve;
        clearTimeout(attempt.timer);
        attempt.timer = window.setTimeout(resolve, 1800);
        try { attempt.native!.stop(); } catch { resolve(); }
      });
      if (run.current === attempt) cancel();
    }
    const answer = join(words.current.final, words.current.interim);
    setStage("idle");
    if (!answer) setProblem("quiet");
    return answer;
  }

  function reset() { cancel(); words.current = { final: "", interim: "" }; setText(""); setProblem(null); setStage("idle"); }
  return { stage, text, problem, start, finish, cancel, pause, reset, hasNative: !!Native, supported: !!device || !!Native };
}
