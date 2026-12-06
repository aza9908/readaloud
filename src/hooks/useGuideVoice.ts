import { useCallback, useEffect, useRef, useState } from "react";
import { prepareWaveRecorder } from "@/lib/recordWave";
import { useForPlayback } from "@/lib/audioSession";
import { speakBookText } from "@/lib/speechService";
import { alignedWordStarts, voicedSpan, wordAt, wordStarts } from "@/lib/karaokeTiming";
import { buildMouthTrack, mouthAt, type GlyphTiming, type VoiceShape } from "@/lib/guideArticulation";
import type { Language } from "@/lib/types";
import type { VoiceMood } from "../../server/shyraq-talk.mjs";
import lines from "@/lib/guideLines.json";

const clips = import.meta.glob<string>("/src/assets/guide/*.mp3", { eager: true, import: "default", query: "?url" });
const timings = import.meta.glob<GlyphTiming[]>("/src/assets/guide/*.timing.json", { eager: true, import: "default" });

export type GuideLine = keyof typeof lines.ru;
export type GuideAudio = { language: Language; line: GuideLine; follow?: (word: number) => void } |
  /**
   * `patient`: a whole page sentence, allowed a long first synthesis; hints stay on a short leash.
   * `syllables`: the word said syllable by syllable with short pauses (a warm-up word), cut on the
   * server from one slow recording of the whole word.
   * `mood`: how Shyraq feels in the line (talk lines); page narration and taught words have none.
   */
  { language: Language; text: string; slow?: boolean; patient?: boolean; syllables?: string[]; mood?: VoiceMood; follow?: (word: number) => void } |
  { effect: "page" | "coins" | "discovery" };
export type VoiceOutcome = "played" | "stopped" | "unavailable";
export type { VoiceShape } from "@/lib/guideArticulation";
type VoiceListener = (level: number, shape?: VoiceShape) => void;
export type SubscribeVoiceLevel = (listener: VoiceListener) => () => void;

function bandAverage(bins: Uint8Array, binHz: number, low: number, high: number) {
  const first = Math.ceil(low / binHz);
  const last = Math.min(bins.length, Math.ceil(high / binHz));
  let sum = 0;
  for (let i = first; i < last; i++) sum += bins[i];
  return sum / Math.max(1, last - first);
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

/** Cache key of a spoken text, or null when the line is too long to keep (a page sentence). */
function textKey(part: GuideAudio) {
  if (!("text" in part)) return null;
  if (part.syllables?.length) return [part.language, "syllables", part.syllables.join("\u00b7")].join(":");
  const short = part.slow ? part.text.length <= 80 && !/\s/u.test(part.text) : part.text.length <= 160;
  // The mood is part of the key: the same words said curiously and calmly are two recordings.
  return short ? [part.language, part.slow ? "slow" : "normal" + (part.mood ? "-" + part.mood : ""), part.text].join(":") : null;
}

interface Playback {
  cancel: AbortController;
  node?: AudioBufferSourceNode;
}

export function useGuideVoice() {
  const context = useRef<AudioContext>();
  const activation = useRef<Promise<void>>();
  const active = useRef<Playback>();
  const cache = useRef(new Map<string, AudioBuffer>());
  const wordCache = useRef(new Map<string, AudioBuffer>());
  const levelListeners = useRef(new Set<VoiceListener>());
  const [playing, setPlaying] = useState(false);

  const publishLevel = useCallback((level: number, shape?: VoiceShape) => {
    levelListeners.current.forEach(listener => listener(level, shape));
  }, []);

  const subscribeVoiceLevel = useCallback<SubscribeVoiceLevel>(listener => {
    levelListeners.current.add(listener);
    return () => { levelListeners.current.delete(listener); };
  }, []);

  // Call inside a tap so iOS permits later coaching audio from the same context.
  const activate = useCallback(() => {
    useForPlayback();
    context.current ??= prepareWaveRecorder();
    // "interrupted" is iOS after a call or when the app was in the background.
    if (context.current && context.current.state !== "running") activation.current = context.current.resume().catch(() => {});
  }, []);
  const isReady = useCallback(() => context.current?.state === "running", []);

  const stop = useCallback(() => {
    const playback = active.current;
    active.current = undefined;
    playback?.cancel.abort();
    try { playback?.node?.stop(); } catch { /* The clip ended. */ }
    publishLevel(0);
    setPlaying(false);
  }, [publishLevel]);

  /**
   * One part as decoded audio. Short lines (a taught word, a fixed phrase of a conversation) are
   * kept, so a line said twice costs one synthesis and the second time starts at once.
   */
  const loadPart = useCallback(async (audio: AudioContext, part: GuideAudio, signal: AbortSignal) => {
    if ("text" in part) {
      const key = textKey(part);
      const stored = key ? wordCache.current.get(key) : undefined;
      if (stored) return stored;
      // The microphone is paused while Shyraq speaks: never keep it closed waiting on a slow
      // server. After 5 s the line is skipped and listening resumes.
      const limit = new AbortController();
      // Page narration may take a while the first time a page is spoken; it never runs while
      // the microphone is listening, so it gets far longer than a hint.
      // A word by syllables is a synthesis and a cut on the server the first time: give it longer.
      const timer = setTimeout(() => limit.abort(), part.patient ? 30000 : part.syllables?.length ? 12000 : 5000);
      signal.addEventListener("abort", () => limit.abort(), { once: true });
      const bytes = await speakBookText(part.language, part.text, !!part.slow, limit.signal, part.syllables, part.mood).finally(() => clearTimeout(timer));
      const decoded = await audio.decodeAudioData(bytes);
      if (key && !signal.aborted) {
        if (wordCache.current.size >= 40) {
          const oldest = wordCache.current.keys().next().value;
          if (oldest) wordCache.current.delete(oldest);
        }
        wordCache.current.set(key, decoded);
      }
      return decoded;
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
  }, []);

  /**
   * Synthesise lines ahead of time, so that when they are spoken they start from memory: the
   * greeting and goodbye of a conversation, "I didn't catch that". Quiet on any failure; it only
   * warms the cache. Call after activate().
   */
  const prepare = useCallback(async (parts: GuideAudio[]) => {
    const audio = context.current;
    if (!audio) return;
    const signal = new AbortController().signal;
    for (const part of parts) {
      if (!("text" in part) || !textKey(part) || wordCache.current.has(textKey(part)!)) continue;
      await loadPart(audio, part, signal).catch(() => undefined);
    }
  }, [loadPart]);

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
      const loadBuffer = (part: GuideAudio) => loadPart(audio, part, signal);
      // Prepare the next sentence during the current one to limit gaps on long pages.
      let nextBuffer = parts[0] ? loadBuffer(parts[0]).catch(() => null) : undefined;
      for (const [index, part] of parts.entries()) {
        if (signal.aborted) return "stopped";
        const buffer = await nextBuffer;
        if (signal.aborted) return "stopped";
        if (!buffer) return "unavailable";
        const next = parts[index + 1];
        nextBuffer = next ? loadBuffer(next).catch(() => null) : undefined;
        await new Promise<void>(resolve => {
          const source = job.node = audio.createBufferSource();
          source.buffer = buffer;
          let startsAt = 0;
          let frame = 0;
          let karaoke = 0;
          // Karaoke: light up each word of the page as Shyraq says it.
          if ("follow" in part && part.follow) {
            const follow = part.follow;
            const said = "text" in part ? part.text : lines[part.language][part.line];
            const recorded = "line" in part ? timings[`/src/assets/guide/${part.language}-${part.line}.timing.json`] : undefined;
            const starts = alignedWordStarts(said, recorded) ?? (() => {
              const [from, to] = voicedSpan(buffer.getChannelData(0), buffer.sampleRate);
              return wordStarts(said, from, to);
            })();
            let shown = -1;
            const tick = () => {
              if (active.current !== job) return;
              const word = wordAt(starts, audio.currentTime - startsAt);
              if (word !== shown && word >= 0) { shown = word; follow(word); }
              karaoke = requestAnimationFrame(tick);
            };
            karaoke = requestAnimationFrame(tick);
          }
          let meter: AnalyserNode | undefined;
          if (!("effect" in part)) {
            const script = "text" in part ? part.text : lines[part.language][part.line];
            const aligned = "line" in part
              ? timings[`/src/assets/guide/${part.language}-${part.line}.timing.json`]
              : undefined;
            const mouthTrack = buildMouthTrack(buffer, script, aligned);
            meter = audio.createAnalyser();
            meter.fftSize = 1024;
            meter.smoothingTimeConstant = .28;
            source.connect(meter);
            meter.connect(audio.destination);
            const samples = new Float32Array(meter.fftSize);
            const bins = new Uint8Array(meter.frequencyBinCount);
            const binHz = audio.sampleRate / meter.fftSize;
            let level = 0;
            const measure = () => {
              if (active.current !== job || !meter) return;
              meter.getFloatTimeDomainData(samples);
              let energy = 0;
              for (const sample of samples) energy += sample * sample;
              const opening = unit((Math.sqrt(energy / samples.length) - .012) * 7.5);
              level = Math.max(opening, level * .59);
              if (level < .035) publishLevel(0);
              else {
                meter.getByteFrequencyData(bins);
                const low = bandAverage(bins, binHz, 220, 780);
                const middle = bandAverage(bins, binHz, 900, 1750);
                const upper = bandAverage(bins, binHz, 1850, 3300);
                const air = bandAverage(bins, binHz, 4000, 5900);
                const voiced = unit((low - air + 28) / 80);
                const syllable = mouthAt(mouthTrack, audio.currentTime - startsAt);
                const influence = aligned ? 1 : mouthTrack.length ? .73 : 0;
                publishLevel(level * (.55 + .45 * voiced), {
                  round: syllable.round * influence + unit(.48 + (middle - upper) / 140) * voiced * (1 - influence),
                  wide: syllable.wide * influence + unit(.44 + (upper - middle) / 125) * (1 - influence),
                  opening: .68 * (1 - influence) + syllable.opening * influence,
                  seal: syllable.seal * influence,
                });
              }
              frame = requestAnimationFrame(measure);
            };
            frame = requestAnimationFrame(measure);
          } else source.connect(audio.destination);
          source.onended = () => {
            cancelAnimationFrame(frame);
            cancelAnimationFrame(karaoke);
            source.disconnect();
            meter?.disconnect();
            if (active.current === job) publishLevel(0);
            resolve();
          };
          startsAt = audio.currentTime;
          source.start(startsAt);
        });
      }
      return signal.aborted ? "stopped" : "played";
    } catch {
      return signal.aborted ? "stopped" : "unavailable";
    } finally {
      if (active.current === job) { active.current = undefined; setPlaying(false); }
    }
  }, [loadPart, publishLevel, stop]);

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

  return { activate, isReady, speak, prepare, stop, playing, subscribeVoiceLevel };
}
