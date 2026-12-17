/**
 * The intro story, shown once per device: three full-screen night scenes with Shyraq and a
 * karaoke subtitle (said words white, the rest grey), «Пропустить» and «Дальше →» on wooden
 * planks. Drawn scenes for now; the original scene videos replace them from public/shyrak.
 */
import { useEffect, useRef, useState } from "react";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { SHYRAK_COPY } from "./copy";
import { SHYRAK_ASSETS, afterFirstPaint, pickVideo, type SceneMedia } from "./assets";
import { ShyrakSprite } from "./ShyrakSprite";
import { ForestScene } from "./ForestScene";
import { markIntroSeen } from "./state";
import { WoodButton } from "./ui";

function Bedroom() {
  return <svg className="sh-intro-art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="shbr" cx=".28" cy=".85" r=".7"><stop offset="0" stopColor="#ff9a42" stopOpacity=".5" /><stop offset=".5" stopColor="#5a2a12" stopOpacity=".25" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
    </defs>
    <rect width="1600" height="900" fill="#15101a" />
    <rect x="980" y="120" width="300" height="260" rx="8" fill="#1d2440" stroke="#3a2a22" strokeWidth="16" />
    <circle cx="1190" cy="200" r="34" fill="#dfe6f5" opacity=".7" />
    <path d="M820 640 h700 v150 h-700z" fill="#3b2a3a" /><path d="M840 560 q120 -60 260 0 v80 h-260z" fill="#e8dfd2" opacity=".75" />
    <path d="M980 600 q260 -90 520 -10 v70 h-520z" fill="#5a4a6a" />
    <path d="M140 900 V560 h500 V900z" fill="#2a1d18" /><path d="M200 900 V650 q130 -120 260 0 V900z" fill="#0c0806" />
    <path d="M90 540 h620 v40 h-620z" fill="#3c2a20" />
    <rect width="1600" height="900" fill="url(#shbr)" />
  </svg>;
}

function MoonWindow() {
  return <svg className="sh-intro-art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="shnight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0f1d45" /><stop offset="1" stopColor="#3b5a92" /></linearGradient>
      <radialGradient id="shmoon" cx=".5" cy=".5" r=".5"><stop offset=".7" stopColor="#f4f6ff" /><stop offset="1" stopColor="#f4f6ff" stopOpacity="0" /></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#shnight)" />
    <circle cx="1050" cy="200" r="150" fill="url(#shmoon)" />
    <path d="M300 700 L640 330 L860 560 L1080 390 L1500 700z" fill="#c8d6f0" /><path d="M640 330 L720 420 L600 440z M1080 390 L1150 470 L1030 470z" fill="#fff" />
    <path d="M0 760 Q500 640 1000 720 T1600 700 V900 H0z" fill="#e6eefc" />
    <rect x="0" y="0" width="420" height="900" fill="#2a1a12" /><rect x="1440" y="0" width="160" height="900" fill="#2a1a12" />
    <rect x="0" y="760" width="1600" height="140" fill="#3a2416" />
  </svg>;
}

/** One picture per line of the story: the recorded scenes, the drawn window, then the forest. */
const SCENES: { media: SceneMedia | null; drawn: (() => JSX.Element) | null }[] = [
  { media: SHYRAK_ASSETS.intro[0], drawn: MoonWindow },
  { media: SHYRAK_ASSETS.intro[1], drawn: Bedroom },
  { media: SHYRAK_ASSETS.intro[2], drawn: Bedroom },
  { media: SHYRAK_ASSETS.intro[3], drawn: Bedroom },
  { media: SHYRAK_ASSETS.introWindow, drawn: MoonWindow },
  { media: SHYRAK_ASSETS.forest, drawn: null },
];
const WORD_MS = 380;

/** One scene layer: the poster at once, the recording over it once it plays (once, held on its last frame). */
function SceneLayer({ index, shown }: { index: number; shown: boolean }) {
  const scene = SCENES[index];
  const [poster, setPoster] = useState(!!scene.media);
  const [video, setVideo] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Neighbours show only their poster; the recording starts when its scene comes on.
  useEffect(() => {
    if (!shown || video || !scene.media || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return afterFirstPaint(() => setVideo(pickVideo(scene.media!)));
  }, [shown, video, scene.media]);
  const recorded = !!scene.media && (poster || playing);
  const Drawn = scene.drawn;
  return <div className="sh-intro-layer" data-shown={shown || undefined} data-scene={index}>
    {!recorded && (Drawn ? <><Drawn /><span className="sh-intro-shyrak" data-scene={index}><ShyrakSprite mood={index === 4 ? "look" : "hello"} /></span></>
      : <ForestScene label="" mascot={<ShyrakSprite mood="hello" />} onMascot={() => {}} />)}
    {scene.media && poster && <img className="sh-scene-media" src={scene.media.poster} srcSet={scene.media.posterSet} sizes="100vw" alt="" decoding="async" onError={() => setPoster(false)} />}
    {scene.media && video && <video className="sh-scene-media" data-playing={playing || undefined} src={video} autoPlay muted playsInline
      disablePictureInPicture preload="auto" aria-hidden="true" onPlaying={() => setPlaying(true)} onError={() => { setVideo(null); setPlaying(false); }} />}
  </div>;
}

export default function IntroStory({ onDone }: { onDone: () => void }) {
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const [scene, setScene] = useState(0);
  const [said, setSaid] = useState(0);
  const next = useRef<HTMLButtonElement>(null);
  const words = c.intro[scene].split(" ");
  const finish = () => { markIntroSeen(); onDone(); };

  useEffect(() => { next.current?.focus(); }, []);
  useEffect(() => {
    setSaid(0);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setSaid(words.length); return; }
    const timer = window.setInterval(() => setSaid(n => (n >= words.length ? n : n + 1)), WORD_MS);
    return () => window.clearInterval(timer);
  }, [scene, words.length]);

  const last = scene === SCENES.length - 1;
  // The current scene and its neighbours stay mounted, so the next one is ready and the change is a crossfade.
  return <div className="sh-intro" role="dialog" aria-modal="true" aria-label={c.intro[scene]} lang={language}
    onKeyDown={event => { if (event.key === "Escape") finish(); }}>
    {SCENES.map((_, i) => Math.abs(i - scene) <= 1 && <SceneLayer key={i} index={i} shown={i === scene} />)}
    <WoodButton className="sh-intro-skip" onClick={finish}>{c.skip}</WoodButton>
    <p className="sh-subtitle" aria-hidden="true">
      {words.map((word, i) => <span key={scene + "-" + i} data-said={i < said || undefined}>{word} </span>)}
    </p>
    <WoodButton ref={next} className="sh-intro-next" onClick={() => (last ? finish() : setScene(s => s + 1))}>
      {last ? c.begin : c.next + " →"}
    </WoodButton>
  </div>;
}
