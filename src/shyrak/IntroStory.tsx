/** One timed narration per language drives one uninterrupted movie and its captions.
 * No speech requests during playback. The home microphone and fire stay unmounted. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import type { Language } from "@/lib/types";
import { SHYRAK_COPY } from "./copy";
import { SHYRAK_ASSETS, videoSources } from "./assets";
import { WoodButton } from "./ui";
import { captionAt, durationMs, boundaries } from "./introTimeline";
import "./shyrak.css";

const ui = {
  ru: { title: "История Bookser", play: "Смотреть со звуком", resume: "Продолжить", pause: "Пауза", sound: "Включить голос", mute: "Выключить голос", again: "Сначала", retry: "Повторить", error: "Не удалось загрузить голос" },
  kk: { title: "Bookser хикаясы", play: "Дыбыспен көру", resume: "Жалғастыру", pause: "Кідірту", sound: "Дыбысты қосу", mute: "Дыбысты өшіру", again: "Басынан", retry: "Қайталау", error: "Дыбыс жүктелмеді" },
  en: { title: "Bookser’s story", play: "Play with sound", resume: "Resume", pause: "Pause", sound: "Unmute", mute: "Mute", again: "Restart", retry: "Try again", error: "Couldn't load narration" },
};

type Props = { language: Language; onDone: () => void; spoken: boolean };
type Mode = "starting" | "playing" | "paused" | "blocked" | "error";

function Movie({ language, onDone, spoken }: Props) {
  const copy = SHYRAK_COPY[language];
  const labels = ui[language];
  const audio = useRef<HTMLAudioElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  const generation = useRef(0);
  const [mode, setMode] = useState<Mode>("starting");
  const [muted, setMuted] = useState(!spoken);
  const [caption, setCaption] = useState(() => captionAt(language, 0));
  const [sources] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches
    ? [] : videoSources(SHYRAK_ASSETS.story));
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const src = sources[index];

  const pause = useCallback(() => {
    ++generation.current;
    audio.current?.pause();
    film.current?.pause();
    setMode("paused");
  }, []);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    pause();
    onDone();
  };
  const play = useCallback(() => {
    const track = audio.current;
    if (!track || done.current) return;
    const id = ++generation.current;
    setMode("starting");
    if (track.error) track.load();
    // Call play in the gesture itself on iOS. Never advance silently if autoplay is denied.
    const start = track.play();
    // On low-power iPhones muted playback may also require the same tap.
    const video = film.current;
    if (video && navigator.userActivation?.isActive) void video.play().catch(() => {});
    void start.catch(error => {
      if (id !== generation.current) return;
      film.current?.pause();
      if (video?.readyState) video.currentTime = track.currentTime;
      setMode(error.name === "NotAllowedError" ? "blocked" : "error");
    });
  }, []);
  const follow = useCallback(() => {
    const video = film.current, track = audio.current;
    if (!video || !track || track.paused || track.ended || video.error) return;
    if (video.readyState >= 1 && !video.seeking) {
      // Rejoin after a stall. For small drift, nudge the silent picture, never the voice.
      const drift = track.currentTime - video.currentTime;
      if (Math.abs(drift) > .36) video.currentTime = track.currentTime;
      const rate = Math.abs(drift) > .05 && Math.abs(drift) <= .36 ? 1 + Math.sign(drift) * .045 : 1;
      if (Math.abs(video.playbackRate - rate) > .001) video.playbackRate = rate;
    }
    if (video.paused && !video.ended) void video.play().catch(error => {
      if (error.name !== "AbortError" && film.current === video) setVisible(false);
    });
  }, []);
  useEffect(() => {
    const track = audio.current!;
    const video = film.current;
    const background = () => { if (document.hidden && !track.paused) pause(); };
    document.addEventListener("visibilitychange", background);
    if (document.hidden) setMode("paused"); else play();
    return () => {
      document.removeEventListener("visibilitychange", background);
      ++generation.current;
      track.pause();
      video?.pause();
    };
  }, [pause, play]);
  useEffect(() => {
    if (mode !== "playing") return;
    let frame = 0, last = -1;
    function update() {
      const track = audio.current;
      if (!track || track.ended) return;
      const ms = track.currentTime * 1000;
      if (progress.current) progress.current.style.transform = "scaleX(" + Math.min(1, ms/durationMs) + ")";
      const position = captionAt(language, ms);
      if (last !== position.word) {
        last = position.word;
        setCaption(position);
      }
      frame = requestAnimationFrame(update);
    }
    update();
    return () => cancelAnimationFrame(frame);
  }, [language, mode]);
  const restart = () => {
    if (!audio.current) return;
    audio.current.currentTime = 0;
    if (film.current?.readyState) film.current.currentTime = 0;
    setCaption(captionAt(language, 0));
    play();
  };
  const chapter = caption.scene;
  const still = [...SHYRAK_ASSETS.intro, SHYRAK_ASSETS.introWindow, SHYRAK_ASSETS.forest][chapter];
  const showStart = mode === "blocked" || mode === "error" || mode === "paused";
  return <div className="sh-intro" role="dialog" aria-modal="true" aria-label={labels.title} lang={language}
    data-scene={chapter} onKeyDown={e => { if (e.key === "Escape") finish(); }}>
    <div className="sh-intro-film" aria-hidden="true">
      {(!src || !visible) && <img src={still.poster} srcSet={still.posterSet} sizes="100vw" alt="" />}
      {src && <video key={src} ref={film} src={src} playsInline muted disablePictureInPicture preload="auto"
        data-visible={visible || undefined} onLoadedData={() => setVisible(true)} onCanPlay={follow} onPlaying={() => setVisible(true)}
        onError={() => { setVisible(false); setIndex(i => i + 1); }} />}
    </div>
    <audio ref={audio} src={SHYRAK_ASSETS.narration(language)} muted={muted} preload="auto"
      onPlaying={() => { if (!audio.current?.paused) { setMode("playing"); follow(); } }}
      onWaiting={() => film.current?.pause()} onTimeUpdate={follow} onSeeked={follow}
      onPause={() => { film.current?.pause(); if (audio.current?.paused && !audio.current.ended) setMode(m => m === "playing" ? "paused" : m); }}
      onEnded={finish} onError={() => { film.current?.pause(); setMode("error"); }}/>
    <header>
      <button type="button" className="story-tool" onClick={() => setMuted(m => !m)}
        aria-label={muted ? labels.sound : labels.mute}>{muted ? <VolumeX /> : <Volume2 />}</button>
      <WoodButton className="sh-intro-skip" onClick={finish}>{copy.skip}</WoodButton>
    </header>
    {showStart && <div className="story-resume">
      {mode === "error" && <span role="alert">{labels.error}</span>}
      <button autoFocus type="button" onClick={() => {
        if (mode === "blocked" && audio.current) { audio.current.muted = false; setMuted(false); }
        play();
      }}><Play fill="currentColor" size={22}/>{mode === "error" ? labels.retry : mode === "blocked" ? labels.play : labels.resume}</button>
    </div>}
    <footer>
      <p className="sh-subtitle" aria-label={copy.intro[chapter]}>
        {copy.intro[chapter].split(" ").map((word,i) =>
          <span key={chapter+"-"+i} data-said={i <= caption.local || undefined} aria-hidden="true">{word} </span>)}
      </p>
      <div className="story-tools">
        <button className="story-tool" type="button" aria-label={mode === "playing" ? labels.pause : labels.resume}
          onClick={mode === "playing" ? pause : play}>{mode === "playing" ? <Pause fill="currentColor"/> : <Play fill="currentColor"/>}</button>
        <div className="story-progress" aria-hidden="true"><span ref={progress} />
          {boundaries.slice(1,-1).map(t => <i key={t} style={{left: t*100/durationMs + "%"}} />)}
        </div>
        <button className="story-tool" type="button" aria-label={labels.again} onClick={restart}><RotateCcw/></button>
      </div>
    </footer>
  </div>;
}

export default function IntroStory({ onDone, locale }: { onDone: () => void; locale?: Language }) {
  const { language, spoken } = useGuidePreferences();
  return <Movie key={locale ?? language} onDone={onDone} language={locale ?? language} spoken={locale ? true : spoken} />;
}
