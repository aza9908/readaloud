import { useCallback, useEffect, useRef, useState } from "react";
import { prepareWaveRecorder } from "@/lib/recordWave";
import { speakBookText } from "@/lib/speechService";
import type { Language } from "@/lib/types";
import lines from "@/lib/guideLines.json";

const clips = import.meta.glob<string>("/src/assets/guide/*.mp3", { eager: true, import: "default", query: "?url" });

export type GuideLine = keyof typeof lines.ru;
export type GuideAudio = { language: Language; line: GuideLine } | { language: Language; text: string; slow?: boolean } |
  { effect: "page" | "coins" };
export type VoiceOutcome = "played" | "stopped" | "unavailable";

interface Playback {
  cancel: AbortController;
  node?: AudioBufferSourceNode;
}

export function useGuideVoice() {
  const context = useRef<AudioContext>();
  const activation = useRef<Promise<void>>();
  const active = useRef<Playback>();
  const cache = useRef(new Map<string, AudioBuffer>());
  const [playing, setPlaying] = useState(false);

  // Call inside a tap so iOS permits later coaching audio from the same context.
  const activate = useCallback(() => {
    context.current ??= prepareWaveRecorder();
    if (context.current?.state === "suspended") activation.current = context.current.resume().catch(() => {});
  }, []);

  const stop = useCallback(() => {
    const playback = active.current;
    active.current = undefined;
    playback?.cancel.abort();
    try { playback?.node?.stop(); } catch { /* The clip ended. */ }
    setPlaying(false);
  }, []);

  const speak = useCallback(async (parts: GuideAudio[]): Promise<VoiceOutcome> => {
    stop();
    const audio = context.current;
    if (!audio) return "unavailable";
    const job: Playback = { cancel: new AbortController() };
    active.current = job;
    setPlaying(true);
    const signal = job.cancel.signal;
    try {
      let timer: number | undefined;
      try {
        if (audio.state !== "running") await Promise.race([
          activation.current ?? Promise.resolve(),
          new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1200); }),
        ]);
      } finally { clearTimeout(timer); }
      if (signal.aborted) return "stopped";
      if (audio.state !== "running") return "unavailable";
      const loadBuffer = async (part: GuideAudio) => {
        if ("text" in part) {
          const bytes = await speakBookText(part.language, part.text, !!part.slow, signal);
          return audio.decodeAudioData(bytes);
        }
        const clip = "effect" in part ? part.effect : part.language + "-" + part.line;
        const existing = cache.current.get(clip);
        if (existing) return existing;
        const url = clips["/src/assets/guide/" + clip + ".mp3"];
        if (!url) throw new Error("Guide clip unavailable");
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error("Guide clip unavailable");
        const decoded = await audio.decodeAudioData(await response.arrayBuffer());
        cache.current.set(clip, decoded);
        return decoded;
      };
      // Load and play in order. Long pages can span several requests to the same voice.
      for (const part of parts) {
        if (signal.aborted) return "stopped";
        const buffer = await loadBuffer(part);
        if (signal.aborted) return "stopped";
        await new Promise<void>(resolve => {
          const source = job.node = audio.createBufferSource();
          source.buffer = buffer;
          source.connect(audio.destination);
          source.onended = () => { source.disconnect(); resolve(); };
          source.start();
        });
      }
      return signal.aborted ? "stopped" : "played";
    } catch {
      return signal.aborted ? "stopped" : "unavailable";
    } finally {
      if (active.current === job) { active.current = undefined; setPlaying(false); }
    }
  }, [stop]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
      void context.current?.close().catch(() => {});
      context.current = undefined;
    };
  }, [stop]);

  return { activate, speak, stop, playing };
}
