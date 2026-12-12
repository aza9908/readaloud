import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { restingMouth } from "@/lib/guideArticulation";
import { createMotion, type ShyraqBeat, type ShyraqMood } from "@/lib/shyraqMotion";
import type { ConversationFlame, FlameCue } from "@/lib/flameResponse";
import { drawShyraq } from "@/lib/drawShyraq";
import flame from "@/assets/companions/shyraq-flame.webp";

export type { ShyraqBeat, ShyraqMood } from "@/lib/shyraqMotion";
export type SubscribeBeat = (listener: (beat: ShyraqBeat) => void) => () => void;

export function ShyraqAvatar({ subscribeVoiceLevel, playing, mood = "hello", subscribeBeat, listeningLevel, conversation }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  mood?: ShyraqMood;
  subscribeBeat?: SubscribeBeat;
  listeningLevel?: { readonly current: number };
  conversation?: ConversationFlame;
}) {
  const rig = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const voice = useRef({ level: 0, shape: restingMouth, tone: undefined as ShyraqMood | undefined });
  const state = useRef({ playing, mood, listeningLevel, conversation });
  state.current = { playing, mood, listeningLevel, conversation };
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

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const { playing, mood, listeningLevel, conversation } = state.current;
      if ((!conversation && !texture.naturalWidth) || !visible || document.hidden || now - lastDraw < 14) return;
      const reduce = preference.matches;
      const { level, shape, tone } = voice.current;
      // The audible part wins over the screen's default pose, including in a multi-part reply.
      const shown = playing && tone ? tone : mood;
      if (reduce && lastReduced && !playing && !lastPlaying && shown === lastMood && conversation?.cue === lastCue) return;
      lastCue = conversation?.cue;
      lastDraw = now;
      lastPlaying = playing;
      lastReduced = reduce;
      lastMood = shown;
      const pose = step(now / 1000, {
        mood: shown, level: playing ? level : 0, shape, listening: listeningLevel?.current ?? 0,
        hit: beats.current.hit, miss: beats.current.miss, reduce, conversation,
      });
      drawShyraq(ctx, texture, pose);
      if (element.dataset.expression !== shown) element.dataset.expression = shown;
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
  </span>;
}
