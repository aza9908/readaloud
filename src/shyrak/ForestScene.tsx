/**
 * The home scene: a night forest with a campfire and Shyraq above it. Drawn as layered SVG with
 * CSS-animated flames and sparks (transform and opacity only, on the compositor), so it costs no
 * main-thread frames. The original prototype video replaces it when `public/shyrak/scene-forest.*`
 * is present (see assets.ts). Under prefers-reduced-motion everything stands still.
 */
import { memo, useEffect, useState, type ReactNode } from "react";
import { SHYRAK_ASSETS, assetPresent, firstPresent } from "./assets";

function Pines({ y, scale, fill, seed }: { y: number; scale: number; fill: string; seed: number }) {
  const trees = [];
  for (let i = 0; i < 9; i++) {
    const x = ((i * 173 + seed * 61) % 1000) / 1000 * 1700 - 50;
    const h = (220 + ((i * 97 + seed * 13) % 130)) * scale;
    const w = h * .42;
    trees.push(<path key={i} d={`M${x} ${y - h} L${x + w / 2} ${y} L${x - w / 2} ${y} Z M${x} ${y - h * .72} L${x + w * .62} ${y - h * .18} L${x - w * .62} ${y - h * .18} Z`} fill={fill} />);
  }
  return <g>{trees}</g>;
}

const Backdrop = memo(function Backdrop() {
  return <svg className="sh-forest" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="shsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0a0f1c" /><stop offset=".55" stopColor="#151a24" /><stop offset="1" stopColor="#1c140e" /></linearGradient>
      <radialGradient id="shfireglow" cx=".3" cy=".86" r=".55"><stop offset="0" stopColor="#ff9a3c" stopOpacity=".55" /><stop offset=".4" stopColor="#c4541a" stopOpacity=".18" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
      <linearGradient id="shground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d1a12" /><stop offset="1" stopColor="#0b0806" /></linearGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#shsky)" />
    <Pines y={640} scale={1.1} fill="#121a24" seed={1} />
    <Pines y={700} scale={1.35} fill="#0f151b" seed={4} />
    <path d="M0 700 Q400 650 800 690 T1600 680 V900 H0Z" fill="url(#shground)" />
    <Pines y={780} scale={1.7} fill="#0a0e11" seed={7} />
    <rect width="1600" height="900" fill="url(#shfireglow)" />
    {/* Ferns and stones near the fire */}
    <g fill="#24301c" opacity=".9">
      <path d="M180 820 q60 -90 140 -110 q-50 40 -70 110z" /><path d="M660 830 q40 -80 120 -100 q-40 40 -60 100z" />
      <path d="M90 860 q80 -60 170 -60 q-60 30 -90 60z" /><path d="M820 860 q70 -50 150 -50 q-50 25 -80 50z" />
    </g>
    <g fill="#3a3129"><ellipse cx="390" cy="800" rx="26" ry="12" /><ellipse cx="590" cy="804" rx="24" ry="11" /><ellipse cx="440" cy="816" rx="20" ry="9" /><ellipse cx="545" cy="818" rx="22" ry="9" /></g>
    {/* Logs */}
    <g>
      <rect x="380" y="770" width="230" height="30" rx="15" fill="#5a3a22" transform="rotate(-8 495 785)" />
      <rect x="390" y="772" width="220" height="28" rx="14" fill="#6b4529" transform="rotate(9 500 786)" />
      <ellipse cx="604" cy="769" rx="12" ry="14" fill="#a7744a" transform="rotate(9 500 786)" />
    </g>
    {/* Mushrooms and fireflies */}
    <g><rect x="232" y="772" width="8" height="22" rx="3" fill="#e9dcc6" /><ellipse cx="236" cy="772" rx="20" ry="11" fill="#b8572e" />
      <rect x="1010" y="786" width="7" height="18" rx="3" fill="#e9dcc6" /><ellipse cx="1013" cy="786" rx="16" ry="9" fill="#a24c28" /></g>
  </svg>;
});

/** The fire itself, three CSS flames over the logs. */
function Campfire() {
  return <div className="sh-campfire" aria-hidden="true">
    <i className="sh-fl sh-fl1" /><i className="sh-fl sh-fl2" /><i className="sh-fl sh-fl3" /><i className="sh-fl-core" />
    {Array.from({ length: 10 }, (_, i) => <b key={i} className="sh-spark" style={{ ["--i" as string]: i }} />)}
  </div>;
}

function Fireflies() {
  return <div className="sh-fireflies" aria-hidden="true">
    {Array.from({ length: 9 }, (_, i) => <b key={i} style={{ ["--i" as string]: i, top: `${50 + (i * 37) % 36}%` }} />)}
  </div>;
}

export function ForestScene({ children }: { children?: ReactNode }) {
  const [video, setVideo] = useState<string | null>(null);
  const [poster, setPoster] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    // Only look for the original video where motion is welcome and the data is not metered.
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || saveData) {
      void assetPresent(SHYRAK_ASSETS.scenePoster, "image").then(ok => { if (alive && ok) setPoster(SHYRAK_ASSETS.scenePoster); });
      return () => { alive = false; };
    }
    void firstPresent(SHYRAK_ASSETS.sceneVideo, "video").then(url => { if (alive) setVideo(url); });
    void assetPresent(SHYRAK_ASSETS.scenePoster, "image").then(ok => { if (alive && ok) setPoster(SHYRAK_ASSETS.scenePoster); });
    return () => { alive = false; };
  }, []);
  const original = !!video || !!poster;
  return <div className="sh-scene" data-original={original || undefined}>
    {video ? <video className="sh-scene-video" src={video} poster={poster} autoPlay muted loop playsInline onError={() => setVideo(null)} />
      : poster ? <img className="sh-scene-video" src={poster} alt="" onError={() => setPoster(undefined)} />
      : <><Backdrop /><Campfire /><Fireflies /></>}
    {!video && children}
  </div>;
}
