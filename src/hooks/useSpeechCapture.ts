import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceSpeech } from "@/lib/deviceSpeech";
import { SpeechResults, type SpeechResultEvent } from "@/lib/speechResults";

export type SpeechEngine = "browser" | "device";
interface NativeSpeech {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
type Stage = "idle" | "model" | "microphone" | "listening" | "finishing";
type Problem = "tail" | "quiet" | "permission" | "model" | "microphone" | "activation" | "service";
interface Attempt {
  engine: SpeechEngine; native?: NativeSpeech; timer?: number;
  finishing: boolean; ended?: () => void;
}
type BrowserVoice = Window & { SpeechRecognition?: new () => NativeSpeech; webkitSpeechRecognition?: new () => NativeSpeech };
const join = (a: string, b: string) => [a, b].filter(Boolean).join(" ").trim();

function detach(attempt: Attempt) {
  clearTimeout(attempt.timer);
  const rec = attempt.native;
  if (!rec) return;
  rec.onstart = rec.onspeechstart = rec.onresult = rec.onend = rec.onerror = null;
  try { if (rec.abort) rec.abort(); else rec.stop(); } catch { /* Already closed. */ }
  attempt.native = undefined;
}

/** Open speech has its own transcript. A handoff takes the words already heard along with it. */
export function useSpeechCapture(lang: string, device: DeviceSpeech | null, preferred: SpeechEngine) {
  const browser = window as BrowserVoice;
  const Native = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [stage, setStage] = useState<Stage>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [engine, setEngine] = useState<SpeechEngine>(preferred);
  const [downloadMB, setDownloadMB] = useState<number | null>(null);
  const [heardInput, setHeardInput] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [text, setText] = useState("");
  const words = useRef({ final: "", interim: "" });
  const run = useRef<Attempt | null>(null);

  const cancel = useCallback(() => {
    const old = run.current;
    run.current = null;
    if (!old) return;
    detach(old);
    device?.stop();
    old.ended?.();
  }, [device]);

  const pause = useCallback(() => { cancel(); setProblem(null); setStage("idle"); }, [cancel]);

  useEffect(() => {
    const hide = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pause);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", pause); cancel(); };
  }, [cancel, pause]);

  function start(choice: SpeechEngine = engine, compact = false) {
    if (run.current) cancel();
    const attempt: Attempt = {engine: choice === "browser" && Native ? "browser" : device ? "device" : "browser", finishing: false};
    run.current = attempt;
    const current = () => run.current === attempt;
    const keepWords = () => { words.current = {final: join(words.current.final, words.current.interim), interim: ""}; };
    const fail = (why: Problem) => {
      if (!current()) return;
      cancel(); setStage("idle"); setProblem(why);
    };
    const update = (value: string, final: boolean) => {
      if (!current()) return;
      if (value) { setHeardInput(true); setWaiting(false); }
      if (final) {
        words.current.final = join(words.current.final, value.trim() || words.current.interim);
        words.current.interim = "";
      } else words.current.interim = value.trim();
      setText(join(words.current.final, words.current.interim));
    };
    const watchForWords = () => {
      clearTimeout(attempt.timer);
      attempt.timer = window.setTimeout(() => {
        if (!current() || attempt.finishing) return;
        if (attempt.engine === "browser" && device) startDevice();
        else setWaiting(true);
      }, 6500);
    };
    const listening = () => {
      if (!current() || attempt.finishing) return;
      setStage("listening"); setWaiting(false);
      watchForWords();
    };
    function startDevice() {
      if (!current() || attempt.finishing) return;
      detach(attempt); keepWords();
      if (!device) { fail("service"); return; }
      attempt.engine = "device"; setEngine("device"); setStage("microphone"); setWaiting(false); setHeardInput(false);
      void device.start({
        size: mb => { if (current()) setDownloadMB(mb); },
        stage: value => { if (current()) setStage(value); },
        listening,
        voice: () => { if (current()) setHeardInput(true); },
        transcript: (value, final) => {
          if (value.trim()) clearTimeout(attempt.timer);
          update(value, final);
        },
        failed: (_message, why) => fail(why ?? "microphone"),
      }, undefined, compact);
    }
    let emptyEnds = 0;
    function startNative() {
      if (!current() || attempt.finishing) return;
      if (!Native) { startDevice(); return; }
      detach(attempt); keepWords();
      attempt.engine = "browser"; setEngine("browser"); setStage("microphone");
      const results = new SpeechResults();
      let spoke = false;
      try {
        const rec = new Native();
        attempt.native = rec;
        const live = () => current() && attempt.native === rec;
        rec.lang = lang; rec.continuous = true; rec.interimResults = true;
        rec.onstart = () => { if (live()) listening(); };
        rec.onspeechstart = () => {
          if (live() && !attempt.finishing) { setHeardInput(true); watchForWords(); }
        };
        rec.onresult = event => {
          if (!live()) return;
          const {utterances, interim} = results.read(event);
          if (utterances.some(Boolean) || interim) {
            spoke = true; if (!attempt.finishing) clearTimeout(attempt.timer);
          }
          for (const part of utterances) update(part, true);
          if (interim || !utterances.length) update(interim, false);
        };
        rec.onend = () => {
          if (!live()) return;
          if (attempt.finishing) { attempt.ended?.(); return; }
          detach(attempt); keepWords();
          emptyEnds = spoke ? 0 : emptyEnds + 1;
          if (emptyEnds > 1) { if (device) startDevice(); else fail("quiet"); return; }
          attempt.timer = window.setTimeout(startNative, 180);
        };
        rec.onerror = e => {
          if (!live() || attempt.finishing) return;
          if (e.error === "not-allowed") { fail("permission"); return; }
          if (e.error === "no-speech") return;
          if (device) startDevice(); else fail(e.error === "audio-capture" ? "microphone" : "service");
        };
        attempt.timer = window.setTimeout(() => device ? startDevice() : fail("service"), 6500);
        rec.start();
      } catch (error) {
        if ((error as Error).name === "NotAllowedError") fail("permission");
        else if (device) startDevice(); else fail("service");
      }
    }
    setProblem(null); setHeardInput(false); setWaiting(false);
    if (attempt.engine === "device") startDevice();
    else { device?.prepare(); startNative(); }
  }

  async function finish(): Promise<string> {
    const attempt = run.current;
    let complete = true;
    if (attempt) {
      attempt.finishing = true;
      clearTimeout(attempt.timer);
      setStage("finishing");
      if (attempt.engine === "device") complete = !!(await device?.finish());
      else if (attempt.native) await new Promise<void>(resolve => {
        attempt.ended = resolve;
        attempt.timer = window.setTimeout(() => { complete = false; resolve(); }, 2400);
        try { attempt.native!.stop(); } catch { resolve(); }
      });
      if (run.current !== attempt) return "";
      cancel();
    }
    const answer = join(words.current.final, words.current.interim);
    setStage("idle");
    if (!answer) setProblem("quiet");
    else if (!complete) { setProblem("tail"); return ""; }
    return answer;
  }

  function reset() { pause(); words.current = { final: "", interim: "" }; setText(""); setHeardInput(false); setWaiting(false); }
  return {downloadMB, stage, text, problem, engine, heardInput, waiting, start, finish, cancel, pause, reset, hasNative: !!Native, supported: !!device || !!Native};
}
