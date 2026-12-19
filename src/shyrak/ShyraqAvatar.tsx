import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent, type Ref } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { restingMouth } from "@/lib/guideArticulation";
import { createMotion, type ShyraqBeat, type ShyraqMood } from "@/lib/shyraqMotion";
import { tickleAt, laughDuration, type Tickle, type ConversationFlame, type FlameCue } from "@/lib/flameResponse";
import { drawShyraq } from "@/lib/drawShyraq";
import { shyrakShell } from "@/lib/shell";
import { Bookser } from "@/shyrak/Bookser";
import "@/shyrak/bookser.css";
import "@/shyrak/avatar-sparks.css";
import { playTickle, tickleBusy } from "@/lib/ticklePlayback";
import { tickleClips, tickleReply } from "@/lib/shyraqTickle";
import type { Language } from "@/lib/types";
import flame from "@/assets/companions/shyraq-flame.webp";

export type { ShyraqBeat, ShyraqMood } from "@/lib/shyraqMotion";
export type SubscribeBeat = (listener: (beat: ShyraqBeat) => void) => () => void;

/**
 * In the campfire shell Bookser is the real mascot from the owner's recordings (src/shyrak/Bookser.tsx);
 * the drawn rig below is kept for VITE_SHELL=classic. Same DOM contract: .shyraq-avatar[data-speaking][data-mood]
 * > .shyraq-rig carrying --voice-level.
 */
export function ShyraqAvatar(props: Parameters<typeof DrawnShyraqAvatar>[0]) {
  return shyrakShell ? <RealBookser {...props} /> : <DrawnShyraqAvatar {...props} />;
}

type AvatarProps = Parameters<typeof DrawnShyraqAvatar>[0];

function RealBookser(props: AvatarProps) {
  const { subscribeVoiceLevel, playing, mood = "hello", paused, conversation, listeningLevel, readingLight } = props;
  const { rig, touch, laughing, tickle, laugh } = useTickle(props);
  const tickleFrame = () => {
    const touch = tickle.current, clip = laugh.current;
    if (!touch?.language || !clip) return;
    const elapsed = clip.currentTime;
    return { touch, elapsed, reply: tickleReply(touch.language, elapsed) };
  };
  return <span className="shyraq-avatar shyraq-real" aria-hidden="true" data-speaking={playing} data-mood={mood} data-expression={conversation?.cue}>
    <span className="shyraq-rig" ref={rig}>
      <Bookser mood={mood} playing={playing} paused={paused} subscribeVoiceLevel={subscribeVoiceLevel}
        conversation={conversation} listeningLevel={listeningLevel} readingLight={readingLight} tickle={laughing ? tickleFrame : undefined} />
    </span>
    {props.tickleSound && <span className="shyraq-tickle"
      onPointerEnter={event => { if (event.pointerType === "mouse") touch(event); }}
      onPointerUp={touch} />}
  </span>;
}

// One gesture and audio path for both renderers. Pause an empty listening turn
// before playing the laugh so Bookser never transcribes its own voice.
function useTickle({ playing, tickleSound, listeningTickle }: Pick<AvatarProps, "playing" | "tickleSound" | "listeningTickle">) {
  const rig = useRef<HTMLSpanElement>(null);
  const [laughing, setLaughing] = useState(false);
  const canLaugh = !playing && tickleSound;
  const tickle = useRef<Tickle>();
  const laugh = useRef<HTMLAudioElement>();
  const blocked = useRef(false);
  const cancelLaugh = useRef<() => void>();
  const talkButton = !!listeningTickle;
  useEffect(() => {
    const stop = () => {
      cancelLaugh.current?.();
      blocked.current = false;
    };
    // A click that starts a conversation or reading takes priority over the joke.
    const interrupt = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest("button, input, a");
      if (button && !(talkButton && button.contains(rig.current))) stop();
    };
    document.addEventListener("click", interrupt, true);
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("click", interrupt, true);
      document.removeEventListener("visibilitychange", stop);
      stop();
    };
  }, [canLaugh, talkButton]);

  function tickleAtPosition(x: number, tap: boolean) {
    if (document.hidden) return;
    if (laugh.current) {
      // A click often follows mouse entry. Let the same gesture finish starting
      // the clip, but a later tap can interrupt it, like any spoken reply.
      if (tap && talkButton && laugh.current.currentTime > .35) cancelLaugh.current?.();
      return;
    }
    const next = tickleAt(tickle.current, performance.now() / 1000, x, canLaugh || undefined);
    if (next === tickle.current && !(tap && blocked.current)) return;
    if (!canLaugh) {
      if (!playing) tickle.current = next;
      return;
    }
    if (tickleBusy()) return;
    const clip = new Audio(tickleClips[canLaugh]);
    const resume = listeningTickle?.pause();
    if (resume === false) return;
    tickle.current = next;
    blocked.current = false;
    laugh.current = clip;
    setLaughing(true);
    cancelLaugh.current = playTickle(clip, (played, retry) => {
      if (played && !clip.ended) tickle.current = undefined;
      laugh.current = undefined;
      setLaughing(false);
      cancelLaugh.current = undefined;
      blocked.current = retry;
      resume?.(played);
    });
  }

  // The parent button also handles VoiceOver activation. Outside the listening
  // state, preserve its original action (start talking or interrupt a reply).
  useImperativeHandle(listeningTickle?.tap, () => () => tickleAtPosition(.5, true));

  function touch(event: PointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary) return;
    const tap = event.type === "pointerup";
    if (tap && event.currentTarget.closest("button")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    tickleAtPosition((event.clientX - rect.left) / rect.width, tap);
  }

  return { rig, tickle, laugh, canLaugh, touch, laughing };
}

function DrawnShyraqAvatar({ subscribeVoiceLevel, playing, mood = "hello", subscribeBeat, listeningLevel, conversation, tickleSound = false, listeningTickle, steadyBody = false }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  /** Campfire shell: hold Bookser's loop on its still (the reader's microphone is listening). */
  paused?: boolean;
  mood?: ShyraqMood;
  subscribeBeat?: SubscribeBeat;
  listeningLevel?: { readonly current: number };
  conversation?: ConversationFlame;
  readingLight?: number;
  /** Keep the gold silhouette steady on greeting cards, even when the face changes. */
  steadyBody?: boolean;
  /** The talk button owns taps and keyboard activation. Only pause an empty turn. */
  listeningTickle?: { tap: Ref<() => void>; pause: () => false | ((played: boolean) => void) };
  tickleSound?: Language | false;
}) {
  const { rig, tickle, laugh, canLaugh, touch } = useTickle({ tickleSound, playing, listeningTickle });
  const canvas = useRef<HTMLCanvasElement>(null);
  const voice = useRef({ level: 0, shape: restingMouth, tone: undefined as ShyraqMood | undefined });
  const state = useRef({ playing, mood, listeningLevel, conversation, canLaugh, steadyBody });
  state.current = { playing, mood, listeningLevel, conversation, canLaugh, steadyBody };
  const beats = useRef({ hit: -10, miss: -10 });

  useEffect(() => subscribeBeat?.(beat => { beats.current[beat] = performance.now() / 1000; }), [subscribeBeat]);

  useEffect(() => subscribeVoiceLevel((level: number, shape = restingMouth, tone?: ShyraqMood) => {
    voice.current = { level, shape, tone };
    rig.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel]);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const step = createMotion();
    let frame = 0, lastDraw = -100;
    let visible = true, lastReduced = false, lastPlaying = false;
    let lastMood: ShyraqMood | undefined;
    let lastCue: FlameCue | undefined;
    let lastTouch = false;

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const { playing, mood, listeningLevel, conversation, canLaugh, steadyBody } = state.current;
      if (!visible || document.hidden || now - lastDraw < 14) return;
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
        mood: shown, level: playing ? level : 0, shape, listening: listeningLevel?.current ?? 0,
        hit: beats.current.hit, miss: beats.current.miss, reduce, conversation, tickle: tickle.current, laughTime,
      });
      if (steadyBody) pose.flame = undefined;
      // The spoken tail is a mouth pose only, never an input to body or voice energy.
      drawShyraq(ctx, reply ? { ...pose, jaw: reply.level, shape: reply.shape } : pose);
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
      <img src={flame} width={384} height={384} alt="" draggable={false} />
      <canvas ref={canvas} width={512} height={512} />
    </span>
    <span className="shyraq-tickle"
      onPointerEnter={event => { if (event.pointerType === "mouse") touch(event); }}
      onPointerUp={touch} />
  </span>;
}
