/** One timed narration per language drives one uninterrupted movie and its captions.
 * No speech requests during playback. The home microphone and fire stay unmounted. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { LANGUAGES, type Language } from "@/lib/types";
import { SHYRAK_COPY } from "./copy";
import { SHYRAK_ASSETS, resumePicture, saveSceneData, storySources } from "./assets";
import { WoodButton } from "./ui";
import { captionAt, durationMs, boundaries, introFocus, introLight, introLightBounds, introExitMs, scheduleIntroExit } from "./introTimeline";
import "./shyrak.css";
import "./introOpening.css";

const ui = {
  ru: { title: "История Bookser", play: "Смотреть со звуком", silent: "Смотреть без звука", language: "Язык истории", resume: "Продолжить", pause: "Пауза", sound: "Включить голос", mute: "Выключить голос", again: "Сначала", retry: "Повторить", error: "Не удалось загрузить голос" },
  kk: { title: "Bookser хикаясы", play: "Дыбыспен көру", silent: "Дыбыссыз көру", language: "Хикая тілі", resume: "Жалғастыру", pause: "Кідірту", sound: "Дыбысты қосу", mute: "Дыбысты өшіру", again: "Басынан", retry: "Қайталау", error: "Дыбыс жүктелмеді" },
  en: { title: "Bookser’s story", play: "Play with sound", silent: "Play muted", language: "Story language", resume: "Resume", pause: "Pause", sound: "Unmute", mute: "Mute", again: "Restart", retry: "Try again", error: "Couldn't load narration" },
};

type Props = {
  language: Language; onDone: () => void; muted: boolean;
  toggleMute: () => void; changeLanguage: (language: Language) => void;
};
type Mode = "starting" | "playing" | "paused" | "blocked" | "error" | "closing";

function Movie({ language, onDone, muted, toggleMute, changeLanguage }: Props) {
  const copy = SHYRAK_COPY[language];
  const labels = ui[language];
  const audio = useRef<HTMLAudioElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const light = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  const generation = useRef(0);
  const [mode, setMode] = useState<Mode>("starting");
  const [caption, setCaption] = useState(() => captionAt(language, 0));
  const [saveData] = useState(saveSceneData);
  const [reduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [sources] = useState(() => reduced ? [] : storySources());
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const src = sources[index];
  const chapter = caption.scene;
  const showLight = chapter === 5 && !reduced;

  useEffect(() => {
    const glow = light.current, stage = glow?.parentElement;
    if (!glow || !stage) return;
    const place = () => {
      const { width, height } = stage.getBoundingClientRect();
      const { x, y, size } = introLightBounds(width, height, !visible);
      glow.style.left = x + "px";
      glow.style.top = y + "px";
      glow.style.width = size + "px";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [showLight, visible]);

  const pause = useCallback(() => {
    ++generation.current;
    audio.current?.pause();
    film.current?.pause();
    setMode("paused");
  }, []);
  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    pause();
    onDone();
  }, [pause, onDone]);
  // Do not cut the last syllable or run the closing transition on a skip.
  // A restart, language change or unmount cancels this pending completion.
  useEffect(() => {
    if (mode !== "closing") return;
    const id = generation.current;
    return scheduleIntroExit(() => {
      if (id === generation.current && audio.current?.ended) finish();
    });
  }, [mode, finish]);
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
    // Seeking while the decoder still has only metadata can discard its
    // first pending frame on slow connections. Wait for actual picture data.
    if (video.readyState >= 2 && !video.seeking) {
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
  const showPicture = () => {
    const video = film.current;
    if (!video || video.error || video.readyState < 2) return;
    // Catch up behind the still first, then reveal the synchronized frame.
    follow();
    if (!video.seeking) setVisible(true);
  };
  useEffect(() => {
    const track = audio.current!;
    const video = film.current;
    // WKWebView can mount behind the native launch screen. Begin once the
    // app first becomes visible. A later interruption still needs Resume.
    let awaitingFirstView = document.hidden;
    const background = () => {
      if (document.hidden) {
        if (!track.paused) pause();
      } else if (awaitingFirstView) {
        awaitingFirstView = false;
        play();
      }
    };
    document.addEventListener("visibilitychange", background);
    if (!awaitingFirstView) play();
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
      const video = film.current;
      if (video) {
        const focus = introFocus(video.currentTime * 1000).toFixed(3) + "%";
        if (video.style.getPropertyValue("--pan") !== focus) video.style.setProperty("--pan", focus);
      }
      if (light.current) {
        const inShot = !visible || !video || video.currentTime * 1000 >= boundaries[5] + 600;
        light.current.style.opacity = inShot ? introLight(language, ms).toFixed(4) : "0";
      }
      const position = captionAt(language, ms);
      if (last !== position.word) {
        last = position.word;
        setCaption(position);
      }
      frame = requestAnimationFrame(update);
    }
    update();
    return () => cancelAnimationFrame(frame);
  }, [language, mode, visible]);
  const restart = () => {
    if (!audio.current) return;
    pause();
    if (progress.current) progress.current.style.transform = "scaleX(0)";
    if (light.current) light.current.style.opacity = "0";
    audio.current.currentTime = 0;
    if (film.current?.readyState) {
      film.current.style.removeProperty("--pan");
      film.current.currentTime = 0;
    }
    setCaption(captionAt(language, 0));
    play();
  };
  const still = [...SHYRAK_ASSETS.intro, SHYRAK_ASSETS.introWindow, SHYRAK_ASSETS.forest][chapter];
  const poster = <img src={still.poster} srcSet={saveData ? undefined : still.posterSet} sizes="(orientation: portrait) 110vh, 100vw" alt="" />;
  const showStart = mode === "blocked" || mode === "error" || mode === "paused";
  return <div className="sh-intro" role="dialog" aria-modal="true" aria-label={labels.title} lang={language}
    style={mode === "closing" ? { transitionDuration: introExitMs + "ms" } : undefined}
    data-closing={mode === "closing" || undefined}
    data-scene={chapter} onKeyDown={e => { if (e.key === "Escape") finish(); }}>
    <div className="sh-intro-film" aria-hidden="true">
      {chapter === 0 && src
        ? <div className="story-opening">{poster}</div>
        : (!src || !visible) && poster}
      {src && <video key={src} ref={film} src={src} playsInline muted disablePictureInPicture preload="auto"
        data-visible={visible || undefined}
        onLoadedMetadata={e => { if (index > 0) resumePicture(e.currentTarget, audio.current?.currentTime ?? 0); }}
        onLoadedData={showPicture} onSeeked={showPicture} onCanPlay={follow} onPlaying={showPicture}
        onError={e => { if (e.currentTarget === film.current) { setVisible(false); setIndex(index + 1); } }} />}
      {showLight && <span ref={light} className="story-glow" />}
    </div>
    <audio ref={audio} src={SHYRAK_ASSETS.narration(language)} muted={muted} preload="auto"
      onPlaying={() => { if (!audio.current?.paused) { setMode("playing"); follow(); } }}
      onWaiting={() => film.current?.pause()} onTimeUpdate={follow} onSeeked={follow}
      onPause={() => {
        if (!audio.current?.paused) return;
        film.current?.pause();
        if (!audio.current.ended) setMode(m => m === "playing" ? "paused" : m);
      }}
      onEnded={() => {
        if (!audio.current?.ended || done.current) return;
        film.current?.pause();
        if (progress.current) progress.current.style.transform = "scaleX(1)";
        if (reduced) finish();
        else setMode("closing");
      }} onError={() => { film.current?.pause(); setMode("error"); }}/>
    <header>
      <div className="story-options">
        <button type="button" className="story-tool" onClick={toggleMute}
          aria-label={muted ? labels.sound : labels.mute}>{muted ? <VolumeX /> : <Volume2 />}</button>
        <label className="story-language">
          <span aria-hidden="true">{LANGUAGES.find(option => option.value === language)?.label}</span>
          <ChevronDown size={16} aria-hidden="true" />
          <select aria-label={labels.language} value={language} onChange={e => changeLanguage(e.target.value as Language)}>
            {LANGUAGES.map(option => <option key={option.value} value={option.value} lang={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>
      <WoodButton className="sh-intro-skip" onClick={finish}>{copy.skip}</WoodButton>
    </header>
    {showStart && <div className="story-resume">
      {mode === "error" && <span role="alert">{labels.error}</span>}
      <button autoFocus type="button" onClick={play}>
        <Play fill="currentColor" size={22}/>
        {mode === "error" ? labels.retry : mode === "blocked" ? (muted ? labels.silent : labels.play) : labels.resume}
      </button>
    </div>}
    <footer>
      <p className="sh-subtitle" aria-label={copy.intro[chapter]}>
        {copy.intro[chapter].split(" ").map((word,i) =>
          <span key={chapter+"-"+i} data-said={i <= caption.local || undefined} aria-hidden="true">{word} </span>)}
      </p>
      <div className="story-tools">
        <button className="story-tool" type="button" aria-label={mode === "playing" ? labels.pause : mode === "closing" ? labels.again : labels.resume}
          onClick={mode === "playing" ? pause : mode === "closing" ? restart : play}>{mode === "playing" ? <Pause fill="currentColor"/> : <Play fill="currentColor"/>}</button>
        <div className="story-progress" aria-hidden="true"><span ref={progress} />
          {boundaries.slice(1,-1).map(t => <i key={t} style={{left: t*100/durationMs + "%"}} />)}
        </div>
        <button className="story-tool" type="button" aria-label={labels.again} onClick={restart}><RotateCcw/></button>
      </div>
    </footer>
  </div>;
}

export default function IntroStory({ onDone, locale }: { onDone: () => void; locale?: Language }) {
  const { language, setLanguage, spoken } = useGuidePreferences();
  // A replay link can preview another language without changing family settings.
  // Choosing a language explicitly also updates the interface after the film.
  const [preview, setPreview] = useState(locale);
  const [muted, setMuted] = useState(!spoken);
  const current = preview ?? language;
  return <Movie key={current} onDone={onDone} language={current} muted={muted}
    toggleMute={() => setMuted(value => !value)}
    changeLanguage={next => { setPreview(undefined); setLanguage(next); }} />;
}
