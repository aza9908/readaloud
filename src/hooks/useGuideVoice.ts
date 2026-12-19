import { useCallback, useEffect, useRef, useState } from "react";
import { prepareWaveRecorder } from "@/lib/recordWave";
import { useForPlayback } from "@/lib/audioSession";
import { speakBookText } from "@/lib/speechService";
import { alignedWordStarts, nextCaptionWord, voicedSpan, wordAt, wordStarts } from "@/lib/karaokeTiming";
import { buildMouthTrack, mouthAt, type GlyphTiming, type VoiceShape } from "@/lib/guideArticulation";
import { dialoguePadMs, synthesisTimeoutMs, TAIL_PAD_MS, warmGreeting } from "@/lib/spokenTiming";
import { VoiceQueue, type VoiceTurn } from "@/lib/voiceQueue";
import type { Language } from "@/lib/types";
import type { VoiceMood } from "../../server/shyraq-talk.mjs";
import lines from "@/lib/guideLines.json";
import { guideClipName, guideLineAsText, practiceClipName, russianPracticePath, talkGreetingClip } from "@/lib/guideClips";
import { kazakhPracticeTake, practiceReplay } from "@/lib/kazakhPracticeAudio";

const clips = import.meta.glob<string>("/src/assets/guide/*.mp3", { eager: true, import: "default", query: "?url" });
// Vite emits hashed URLs. Only the recording on the current card is fetched.
const recordings = import.meta.glob<string>(["/server/deploy/kk-practice/*.mp3", "/server/deploy/ru-practice/*.mp3"], { eager: true, import: "default", query: "?url&no-inline" });
const timings = import.meta.glob<GlyphTiming[]>("/src/assets/guide/*.timing.json", { eager: true, import: "default" });

export type GuideLine = keyof typeof lines.ru;
export type GuideAudio = { language: Language; line: GuideLine; follow?: (word: number) => void } |
  /**
   * `patient`: a whole page sentence, allowed a long first synthesis; hints stay on a short leash.
   * `syllables`: the word said syllable by syllable with short pauses, cut from one recording.
   * `mood`: how Shyraq feels in the line (talk lines); page narration and taught words have none.
   */
  { language: Language; text: string; slow?: boolean; practice?: boolean; patient?: boolean; syllables?: string[]; mood?: VoiceMood; follow?: (word: number) => void } |
  { effect: "page" | "coins" | "discovery" };
export type VoiceOutcome = "played" | "stopped" | "unavailable";
/**
 * automatic: a line nobody tapped for (praise after a page, an idle hint, the next warm-up word).
 * It never cuts the current line: it waits for it to finish, and is dropped by stop().
 * onStart: called when the line really begins (after any wait), to show its words.
 */
export interface SpeakOptions { introduction?: boolean; conversation?: boolean; automatic?: boolean; onStart?: () => void }
export type { VoiceShape } from "@/lib/guideArticulation";
/** tone: the mood of the line being heard (talk lines), so Shyraq's face matches his voice. */
type VoiceListener = (level: number, shape?: VoiceShape, tone?: VoiceMood) => void;
export type SubscribeVoiceLevel = (listener: VoiceListener) => () => void;

function bandAverage(bins: Uint8Array, binHz: number, low: number, high: number) {
  const first = Math.ceil(low / binHz);
  const last = Math.min(bins.length, Math.ceil(high / binHz));
  let sum = 0;
  for (let i = first; i < last; i++) sum += bins[i];
  return sum / Math.max(1, last - first);
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

// On iPhone opening the microphone can briefly interrupt the output route.
// Resume the same buffer at the same sample. Closing a screen still cancels
// immediately and a permanent interruption never leaves the voice busy.
function resumeSpeech(audio: AudioContext, signal: AbortSignal) {
  if (signal.aborted || audio.state === "closed") return Promise.resolve(false);
  if (audio.state === "running") return Promise.resolve(true);
  return new Promise<boolean>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      audio.removeEventListener("statechange", check);
      resolve(!signal.aborted && audio.state === "running");
    };
    const check = () => { if (audio.state === "running" || audio.state === "closed") finish(); };
    const timer = window.setTimeout(finish, 1200);
    signal.addEventListener("abort", finish, { once: true });
    audio.addEventListener("statechange", check);
    void audio.resume().then(check, check);
  });
}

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
  turn: VoiceTurn | null;
}

/**
 * The audio with TAIL_PAD_MS of quiet after it. The last sound of a line used to be lost: on iPhone
 * the session switches to play-and-record the moment the microphone opens and drops what is still
 * in the output buffer (~200 ms), and some recorded clips (Kazakh, English) end on the last letter
 * with no silence at all. With the pad, 'ended' fires only after the voice has fully died away.
 */
export function withTail(audio: BaseAudioContext, buffer: AudioBuffer, padMs = TAIL_PAD_MS) {
  const extra = Math.round(buffer.sampleRate * padMs / 1000);
  if (extra <= 0) return buffer;
  const padded = audio.createBuffer(buffer.numberOfChannels, buffer.length + extra, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) padded.copyToChannel(buffer.getChannelData(channel), channel);
  return padded;
}

export function useGuideVoice() {
  const context = useRef<AudioContext>();
  const activation = useRef<Promise<void>>();
  const active = useRef<Playback>();
  const queue = useRef(new VoiceQueue());
  const cache = useRef(new Map<string, AudioBuffer>());
  const wordCache = useRef(new Map<string, AudioBuffer>());
  const levelListeners = useRef(new Set<VoiceListener>());
  const [playing, setPlaying] = useState(false);

  const publishLevel = useCallback((level: number, shape?: VoiceShape, tone?: VoiceMood) => {
    levelListeners.current.forEach(listener => listener(level, shape, tone));
  }, []);

  const subscribeVoiceLevel = useCallback<SubscribeVoiceLevel>(listener => {
    levelListeners.current.add(listener);
    return () => { levelListeners.current.delete(listener); };
  }, []);

  // Call inside a tap so iOS permits later coaching audio from the same context.
  const activate = useCallback(() => {
    useForPlayback();
    if (!context.current || context.current.state === "closed") context.current = prepareWaveRecorder();
    // "interrupted" is iOS after a call or when the app was in the background.
    if (context.current && context.current.state !== "running") activation.current = context.current.resume().catch(() => {});
  }, []);
  const isReady = useCallback(() => context.current?.state === "running", []);

  const stop = useCallback(() => {
    const playback = active.current;
    active.current = undefined;
    // Ends the current turn and drops the automatic lines that were waiting for it.
    queue.current.interrupt();
    playback?.cancel.abort();
    publishLevel(0);
    setPlaying(false);
  }, [publishLevel]);

  const loadClip = useCallback(async (audio: AudioContext, clip: string, signal: AbortSignal, effect = false) => {
    const existing = cache.current.get(clip);
    if (existing) return existing;
    const url = recordings[clip] ?? clips["/src/assets/guide/" + clip + ".mp3"];
    if (!url) throw new Error("Guide clip unavailable");
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error("Guide clip unavailable");
    const raw = await audio.decodeAudioData(await response.arrayBuffer());
    if (signal.aborted) throw signal.reason;
    const decoded = effect ? raw : withTail(audio, raw);
    cache.current.set(clip, decoded);
    return decoded;
  }, []);

  /**
   * One part as decoded audio. Short lines (a taught word, a fixed phrase of a conversation) are
   * kept, so a line said twice costs one synthesis and the second time starts at once.
   */
  const loadPart = useCallback(async (audio: AudioContext, part: GuideAudio, signal: AbortSignal, following = false): Promise<AudioBuffer> => {
    if ("text" in part) {
      const greeting = talkGreetingClip(part);
      const clip = greeting ?? practiceClipName(part) ?? russianPracticePath(part);
      if (clip) {
        try { return await loadClip(audio, clip, signal); }
        catch (error) {
          // Retry the exact greeting once via loadBuffer. Do not replace a
          // reviewed recording with a newly synthesised opening mid-session.
          if (signal.aborted || greeting) throw error;
        }
      }
      const take = kazakhPracticeTake(part);
      const key = take ? take.path + (part.syllables?.length ? ":split" : part.slow ? ":slow" : ":whole") : textKey(part);
      const stored = key ? wordCache.current.get(key) : undefined;
      if (stored) return stored;
      const remember = (decoded: AudioBuffer) => {
        if (key && !signal.aborted) {
          if (wordCache.current.size >= 40) {
            const oldest = wordCache.current.keys().next().value;
            if (oldest) wordCache.current.delete(oldest);
          }
          wordCache.current.set(key, decoded);
        }
        return decoded;
      };
      if (take && recordings[take.path]) {
        try {
          const response = await fetch(recordings[take.path], { signal });
          if (!response.ok) throw new Error("Practice recording unavailable");
          const original = await audio.decodeAudioData(await response.arrayBuffer());
          if (signal.aborted) throw signal.reason;
          if (!part.slow && !part.syllables?.length) return remember(withTail(audio, original));
          const samples = practiceReplay(original.getChannelData(0), original.sampleRate, take.ends, !!part.syllables?.length);
          const replay = audio.createBuffer(1, samples.length, original.sampleRate);
          replay.getChannelData(0).set(samples);
          return remember(withTail(audio, replay));
        } catch (error) {
          if (signal.aborted) throw error;
          // Missing asset or unsupported decoder: keep the original Kazakh server request.
        }
      }
      // The microphone is paused while Shyraq speaks: never keep it closed waiting on a slow
      // server. A short hint gets 5 s, a longer line time in proportion to its length (a flat 5 s
      // skipped long lines), page narration far longer; a part made while an earlier part plays
      // gets the most, since giving up there breaks the line in the middle (spokenTiming.ts).
      const limit = new AbortController();
      const timer = setTimeout(() => limit.abort(), synthesisTimeoutMs(part, following));
      signal.addEventListener("abort", () => limit.abort(), { once: true });
      const { bytes, cacheable } = await speakBookText(part.language, part.text, !!part.slow, limit.signal, part.syllables, part.mood).finally(() => clearTimeout(timer));
      const decoded = withTail(audio, await audio.decodeAudioData(bytes));
      return cacheable && !take ? remember(decoded) : decoded;
    }
    const clip = "effect" in part ? part.effect : guideClipName(part.language, part.line);
    try {
      return await loadClip(audio, clip, signal, "effect" in part);
    } catch (error) {
      // A missing or broken recording of a line: say the same line live, in the same language.
      if ("effect" in part || signal.aborted) throw error;
      return loadPartRef.current(audio, { ...guideLineAsText(part.language, part.line), follow: part.follow }, signal, following);
    }
  }, [loadClip]);
  const loadPartRef = useRef(loadPart);
  loadPartRef.current = loadPart;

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

  /** Sound effects (page, coins) play beside Shyraq's voice: they never cut a line. */
  const playEffects = useCallback(async (audio: AudioContext, parts: GuideAudio[]): Promise<VoiceOutcome> => {
    try {
      if (audio.state !== "running") await Promise.race([activation.current ?? Promise.resolve(), new Promise(resolve => window.setTimeout(resolve, 1200))]);
      if (audio.state !== "running") return "unavailable";
      for (const part of parts) {
        const buffer = await loadPart(audio, part, new AbortController().signal);
        await new Promise<void>(resolve => {
          const source = audio.createBufferSource();
          source.buffer = buffer;
          source.connect(audio.destination);
          source.onended = () => { source.disconnect(); resolve(); };
          source.start();
        });
      }
      return "played";
    } catch { return "unavailable"; }
  }, [loadPart]);

  const speak = useCallback(async (parts: GuideAudio[], options: SpeakOptions = {}): Promise<VoiceOutcome> => {
    // A line the child tapped for runs inside that tap: wake a suspended audio context now, while
    // iOS and Android still count it as a user gesture, or the buttons look dead on such phones.
    // Only resume the context here: switching the audio session to playback (activate) would end
    // a running microphone capture on iOS/WebKit in the middle of reading.
    if (!options.automatic && context.current && context.current.state !== "running") {
      activation.current = context.current.resume().catch(() => {});
    }
    const audio = context.current;
    if (parts.length && parts.every(part => "effect" in part)) return audio ? playEffects(audio, parts) : "unavailable";
    // A line the child asked for interrupts; an automatic one waits for the current line to end.
    if (!options.automatic) stop();
    const turn = await queue.current.claim(!!options.automatic);
    if (!turn?.live) return "stopped";
    if (!audio || context.current !== audio) { queue.current.release(turn); return "unavailable"; }
    const job: Playback = { cancel: new AbortController(), turn };
    active.current = job;
    setPlaying(true);
    options.onStart?.();
    const signal = job.cancel.signal;
    const recoverSpeech = options.introduction || options.conversation;
    try {
      let timer: number | undefined;
      try {
        if (audio.state !== "running") await Promise.race([
          activation.current ?? Promise.resolve(),
          new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1200); }),
        ]);
      } finally { clearTimeout(timer); }
      if (signal.aborted) return "stopped";
      if (audio.state !== "running" && !(recoverSpeech && await resumeSpeech(audio, signal))) {
        return signal.aborted ? "stopped" : "unavailable";
      }
      // A part after the first is made while the earlier one plays; when it fails it is asked for
      // once more, so a slow server does not end the line after its first sentence.
      const loadBuffer = (part: GuideAudio, following: boolean) => loadPart(audio, part, signal, following)
        .catch(() => signal.aborted || (!following && !options.introduction) ? null : loadPart(audio, part, signal, true).catch(() => null));
      // Prepare the next sentence during the current one to limit gaps on long pages.
      let nextBuffer = parts[0] ? loadBuffer(parts[0], false) : undefined;
      for (const [index, part] of parts.entries()) {
        if (signal.aborted) return "stopped";
        const buffer = await nextBuffer;
        if (signal.aborted) return "stopped";
        if (!buffer) return "unavailable";
        if (audio.state !== "running" && !(recoverSpeech && await resumeSpeech(audio, signal))) {
          return signal.aborted ? "stopped" : "unavailable";
        }
        const next = parts[index + 1];
        nextBuffer = next ? loadBuffer(next, true) : undefined;
        const completed = await new Promise<boolean>(resolve => {
          const source = audio.createBufferSource();
          const warm = options.introduction && index === 0 && "text" in part && talkGreetingClip(part)
            ? warmGreeting(audio, buffer) : undefined;
          source.buffer = warm?.padded ?? buffer;
          let startsAt = 0;
          let frame = 0;
          let karaoke = 0;
          // A failed file load can fall back to synthesis with different timing.
          const recorded = "line" in part && buffer === cache.current.get(guideClipName(part.language, part.line))
            ? timings[`/src/assets/guide/${part.language}-${part.line}.timing.json`] : undefined;
          // Karaoke: light up each word of the page as Shyraq says it.
          if ("follow" in part && part.follow) {
            const follow = part.follow;
            const said = "text" in part ? part.text : lines[part.language][part.line];
            const starts = alignedWordStarts(said, recorded) ?? (() => {
              const [from, to] = voicedSpan(buffer.getChannelData(0), buffer.sampleRate);
              return wordStarts(said, from, to);
            })();
            let shown = -1;
            const tick = () => {
              if (active.current !== job) return;
              const elapsed = audio.currentTime - startsAt;
              const word = options.introduction ? nextCaptionWord(starts, elapsed, shown) : wordAt(starts, elapsed);
              if (word !== shown && word >= 0) { shown = word; follow(word); }
              karaoke = requestAnimationFrame(tick);
            };
            karaoke = requestAnimationFrame(tick);
          }
          let meter: AnalyserNode | undefined;
          if (!("effect" in part)) {
            const script = "text" in part ? part.text : lines[part.language][part.line];
            const mouthTrack = buildMouthTrack(buffer, script, recorded);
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
              // Keep the tone through the quiet gaps of a line, so the face does not flicker between words.
              if (level < .035) publishLevel(0, undefined, "text" in part ? part.mood : undefined);
              else {
                meter.getByteFrequencyData(bins);
                const low = bandAverage(bins, binHz, 220, 780);
                const middle = bandAverage(bins, binHz, 900, 1750);
                const upper = bandAverage(bins, binHz, 1850, 3300);
                const air = bandAverage(bins, binHz, 4000, 5900);
                const voiced = unit((low - air + 28) / 80);
                // 40 ms look-ahead: lips close in time for м/б/п (co-articulation).
                const syllable = mouthAt(mouthTrack, audio.currentTime - startsAt + .04);
                const influence = recorded ? 1 : mouthTrack.length ? .73 : 0;
                publishLevel(level * (.55 + .45 * voiced), {
                  round: syllable.round * influence + unit(.48 + (middle - upper) / 140) * voiced * (1 - influence),
                  wide: syllable.wide * influence + unit(.44 + (upper - middle) / 125) * (1 - influence),
                  opening: .68 * (1 - influence) + syllable.opening * influence,
                  seal: syllable.seal * influence,
                }, "text" in part ? part.mood : undefined);
              }
              frame = requestAnimationFrame(measure);
            };
            frame = requestAnimationFrame(measure);
          } else source.connect(audio.destination);
          // Watchdog: some phones stop the audio clock (an "interrupted" iOS context, a Bluetooth
          // switch, a call) and then 'ended' never fires. Give a spoken turn a
          // chance to continue from the interruption, still bounded by wall time.
          let settled = false, resuming = false;
          const finish = () => { if (settled) return; done(false); try { source.stop(); } catch { /* already ended */ } };
          const watchdog = window.setTimeout(finish, Math.ceil(source.buffer.duration * 1000) + 1500);
          const onState = () => {
            if (audio.state === "running" || resuming || settled) return;
            if (!recoverSpeech) { finish(); return; }
            resuming = true;
            void resumeSpeech(audio, signal).then(ok => {
              resuming = false;
              if (!ok) finish();
            });
          };
          audio.addEventListener("statechange", onState);
          signal.addEventListener("abort", finish, { once: true });
          const done = (played: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            audio.removeEventListener("statechange", onState);
            signal.removeEventListener("abort", finish);
            cancelAnimationFrame(frame);
            cancelAnimationFrame(karaoke);
            source.disconnect();
            meter?.disconnect();
            if (active.current === job) publishLevel(0);
            resolve(played);
          };
          source.onended = () => done(!warm || audio.currentTime + .08 >= startsAt + buffer.duration);
          const renderAt = audio.currentTime + (options.introduction && !index && !warm ? .08 : 0);
          startsAt = renderAt + (warm?.lead ?? 0);
          // Only remove a portion of the silence added by withTail, never the
          // recording. The final sentence keeps all of it before we listen.
          if (!warm && options.conversation && next && "text" in part && !part.slow && !part.syllables) {
            const skipMs = TAIL_PAD_MS - dialoguePadMs(part.text, part.mood);
            const skippedFrames = Math.floor(skipMs * buffer.sampleRate / 1000);
            source.start(startsAt, 0, (buffer.length - skippedFrames) / buffer.sampleRate);
          } else source.start(renderAt);
        });
        if (!completed && recoverSpeech) return signal.aborted ? "stopped" : "unavailable";
      }
      return signal.aborted ? "stopped" : "played";
    } catch {
      return signal.aborted ? "stopped" : "unavailable";
    } finally {
      if (active.current === job) { active.current = undefined; setPlaying(false); }
      queue.current.release(turn);
    }
  }, [loadPart, playEffects, publishLevel, stop]);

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

  /** A line is being said or waits to be said. */
  const busy = useCallback(() => queue.current.busy, []);

  return { activate, isReady, speak, prepare, stop, playing, busy, subscribeVoiceLevel };
}
