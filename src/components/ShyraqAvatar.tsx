import { useEffect, useRef, type PointerEvent } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { restingMouth } from "@/lib/guideArticulation";
import { createMotion, type ShyraqBeat, type ShyraqMood } from "@/lib/shyraqMotion";
import { tickleAt, laughDuration, type Tickle, type ConversationFlame, type FlameCue } from "@/lib/flameResponse";
import { drawShyraq } from "@/lib/drawShyraq";
import { tickleClips, tickleReply } from "@/lib/shyraqTickle";
import type { Language } from "@/lib/types";
import flame from "@/assets/companions/shyraq-flame.webp";

export type { ShyraqBeat, ShyraqMood } from "@/lib/shyraqMotion";
export type SubscribeBeat = (listener: (beat: ShyraqBeat) => void) => () => void;

export function ShyraqAvatar({ subscribeVoiceLevel, playing, mood = "hello", subscribeBeat, listeningLevel, conversation, tickleSound = false }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  mood?: ShyraqMood;
  subscribeBeat?: SubscribeBeat;
  listeningLevel?: { readonly current: number };
  conversation?: ConversationFlame;
  /** Opt in only on a quiet surface. The animation works even with the microphone open. */
  tickleSound?: Language | false;
}) {
  const rig = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const voice = useRef({ level: 0, shape: restingMouth, tone: undefined as ShyraqMood | undefined });
  const state = useRef({ playing, mood, listeningLevel, conversation });
  state.current = { playing, mood, listeningLevel, conversation };
  const tickle = useRef<Tickle>();
  const laugh = useRef<HTMLAudioElement>();
  const blocked = useRef(false);
  const canLaugh = !playing && tickleSound;
  useEffect(() => {
    const stop = () => {
      blocked.current = false;
      laugh.current?.pause();
    };
    // A click that starts a conversation or reading takes priority over the joke.
    const interrupt = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("button, input, a")) stop();
    };
    document.addEventListener("click", interrupt, true);
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("click", interrupt, true);
      document.removeEventListener("visibilitychange", stop);
      stop();
    };
  }, [canLaugh]);

  function touch(event: PointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary || document.hidden || (laugh.current && !laugh.current.paused)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const next = tickleAt(tickle.current, performance.now() / 1000, (event.clientX - rect.left) / rect.width, canLaugh || undefined);
    if (next === tickle.current && !(blocked.current && event.type === "pointerup")) return;
    tickle.current = next;
    if (!canLaugh || (event.type === "pointerup" && event.currentTarget.closest("button"))) return;
    // Pre-recorded laugh and reply. No TTS request, and no interruption of
    // the guide queue. A tap can retry a hover blocked by autoplay policy.
    blocked.current = false;
    laugh.current?.pause();
    const clip = new Audio(tickleClips[canLaugh]);
    laugh.current = clip;
    void clip.play().catch(error => {
      if (clip === laugh.current && error?.name === "NotAllowedError") blocked.current = true;
    });
  }

  const beats = useRef({ hit: -10, miss: -10 });

  useEffect(() => subscribeBeat?.(beat => { beats.current[beat] = performance.now() / 1000; }), [subscribeBeat]);

  useEffect(() => subscribeVoiceLevel((level: number, shape = restingMouth, tone?: ShyraqMood) => {
    voice.current = { level, shape, tone };
    rig.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel]);

  useEffect(() => {
    const element = canvas.current;
    const texture = image.current;
    const ctx = element?.getContext("2d");
    if (!element || !texture || !ctx) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const step = createMotion();
    let frame = 0, lastDraw = -100;
    let visible = true, lastReduced = false, lastPlaying = false;
    let lastMood: ShyraqMood | undefined;
    let lastCue: FlameCue | undefined;
    let lastTouch = false;

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const { playing, mood, listeningLevel, conversation } = state.current;
      if ((!conversation && !texture.naturalWidth) || !visible || document.hidden || now - lastDraw < 14) return;
      const reduce = preference.matches;
      const { level, shape, tone } = voice.current;
      // The audible part wins over the screen's default pose, including in a multi-part reply.
      const shown = playing && tone ? tone : mood;
      const audio = laugh.current;
      const laughTime = canLaugh && audio && !audio.paused ? audio.currentTime : undefined;
      const reply = canLaugh && laughTime !== undefined ? tickleReply(canLaugh, laughTime) : undefined;
      const touched = !!tickle.current && (laughTime ?? now / 1000 - tickle.current.at) < laughDuration(tickle.current.language);
      if (reduce && !reply && touched === lastTouch && lastReduced && !playing && !lastPlaying && shown === lastMood && conversation?.cue === lastCue) return;
      lastTouch = touched;
      lastCue = conversation?.cue;
      lastDraw = now;
      lastPlaying = playing || !!reply;
      lastReduced = reduce;
      lastMood = shown;
      const pose = step(now / 1000, {
        mood: reply ? "cheerful" : shown, level: playing ? level : reply?.level ?? 0, shape: reply?.shape ?? shape, listening: listeningLevel?.current ?? 0,
        hit: beats.current.hit, miss: beats.current.miss, reduce, conversation, tickle: tickle.current, laughTime,
      });
      drawShyraq(ctx, texture, pose);
      const expression = touched ? "laugh" : reply ? "cheerful" : conversation && conversation.cue !== "gold" ? conversation.cue : shown;
      if (element.dataset.expression !== expression) element.dataset.expression = expression;
      if (!element.dataset.ready) element.dataset.ready = "true";
    };

    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer?.observe(element);
    frame = requestAnimationFrame(paint);
    return () => { observer?.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  return <span className="shyraq-avatar" aria-hidden="true" data-speaking={playing} data-mood={mood}>
    <span className="shyraq-rig" ref={rig}>
      <img src={flame} ref={image} width={384} height={384} alt="" draggable={false} />
      <canvas ref={canvas} width={512} height={512} />
    </span>
    <span className="shyraq-tickle"
      onPointerEnter={event => { if (event.pointerType === "mouse") touch(event); }}
      onPointerUp={touch} />
  </span>;
}
