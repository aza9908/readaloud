/**
 * The home scene: a night forest with a campfire and Shyraq above it. Drawn as layered SVG with
 * CSS-animated flames and sparks (transform and opacity only, on the compositor), so it costs no
 * main-thread frames. The original prototype video replaces it when `public/shyrak/scene-forest.*`
 * is present (see assets.ts). Under prefers-reduced-motion everything stands still.
 */
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { isIOSApp } from "@/lib/platform";
import { SHYRAK_ASSETS, afterFirstPaint, resumePicture, saveSceneData, videoSources, type SceneMedia } from "./assets";

const FIRE_X = 495;

/** A tiered fir. Near layers catch the fire on the side facing it (rim light). */
function fir(x: number, base: number, h: number, key: string, fill: string, rim?: string) {
  const w = h * .46, tiers = 5;
  let d = "";
  for (let t = 0; t < tiers; t++) {
    const top = base - h + (h * .82) * (t / tiers), bottom = top + h * .32, half = w * (.28 + .72 * (t + 1) / tiers) / 2;
    d += `M${x} ${top} Q${x + half * .5} ${bottom - h * .1} ${x + half} ${bottom} Q${x} ${bottom - h * .04} ${x - half} ${bottom} Q${x - half * .5} ${bottom - h * .1} ${x} ${top}Z `;
  }
  // The rim is a gradient across the tree, lit on the side that faces the fire.
  const paint = rim ? `url(#${rim}${x < FIRE_X ? "R" : "L"})` : fill;
  return <g key={key}>
    <rect x={x - h * .018} y={base - h * .12} width={h * .036} height={h * .14} fill="#120c08" />
    <path d={d} fill={paint} />
  </g>;
}

function Forest({ y, scale, fill, seed, rim, count = 9 }: { y: number; scale: number; fill: string; seed: number; rim?: string; count?: number }) {
  const trees = [];
  for (let i = 0; i < count; i++) {
    const x = ((i * 173 + seed * 61) % 1000) / 1000 * 1700 - 50;
    if (Math.abs(x - FIRE_X) < 170 * scale && rim) continue; // keep the clearing around the fire open
    const h = (220 + ((i * 97 + seed * 13) % 130)) * scale;
    trees.push(fir(x, y, h, `${seed}-${i}`, fill, rim && Math.abs(x - FIRE_X) < 700 ? rim : undefined));
  }
  return <g>{trees}</g>;
}

function Fern({ x, y, s, flip = 1 }: { x: number; y: number; s: number; flip?: number }) {
  const leaves = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 9, px = t * 120, py = -t * 70 + t * t * 30;
    leaves.push(<ellipse key={i} cx={px} cy={py} rx={16 * (1 - t * .7)} ry={4.5 * (1 - t * .6)} transform={`rotate(${-40 + t * 20} ${px} ${py})`} />);
    leaves.push(<ellipse key={"b" + i} cx={px} cy={py} rx={14 * (1 - t * .7)} ry={4 * (1 - t * .6)} transform={`rotate(${50 - t * 20} ${px} ${py})`} />);
  }
  return <g transform={`translate(${x} ${y}) scale(${s * flip} ${s})`}>{leaves}</g>;
}

/** Portrait keeps the fire on the left edge of the picture (xMin), landscape centres the picture (xMid). */
const PORTRAIT = "(orientation: portrait), (max-width: 559px)";

const Backdrop = memo(function Backdrop({ align }: { align: "xMinYMax" | "xMidYMax" }) {
  return <svg className="sh-forest" viewBox="0 0 1600 900" preserveAspectRatio={align + " slice"} aria-hidden="true">
    <defs>
      <linearGradient id="shsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0a1122" /><stop offset=".5" stopColor="#17213a" /><stop offset="1" stopColor="#21180f" /></linearGradient>
      <radialGradient id="shmoonglow" cx=".72" cy=".1" r=".35"><stop offset="0" stopColor="#9fb6e8" stopOpacity=".35" /><stop offset="1" stopColor="#9fb6e8" stopOpacity="0" /></radialGradient>
      <linearGradient id="shmist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d7fa6" stopOpacity="0" /><stop offset=".6" stopColor="#6d7fa6" stopOpacity=".16" /><stop offset="1" stopColor="#6d7fa6" stopOpacity="0" /></linearGradient>
      <radialGradient id="shfireglow" cx=".31" cy=".88" r=".5"><stop offset="0" stopColor="#ffb054" stopOpacity=".75" /><stop offset=".3" stopColor="#e3701f" stopOpacity=".32" /><stop offset=".7" stopColor="#7a3210" stopOpacity=".1" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
      <radialGradient id="shground" cx=".31" cy=".1" r=".9"><stop offset="0" stopColor="#5a3a1c" /><stop offset=".35" stopColor="#2a2014" /><stop offset="1" stopColor="#0b0806" /></radialGradient>
      {([["shrimA", "#0f151d", "#5a3218"], ["shrimB", "#080b0e", "#3e2010"]] as const).flatMap(([id, dark, warm]) => [
        <linearGradient key={id + "R"} id={id + "R"} x1="0" x2="1" y1="0" y2="0"><stop offset=".45" stopColor={dark} /><stop offset="1" stopColor={warm} /></linearGradient>,
        <linearGradient key={id + "L"} id={id + "L"} x1="1" x2="0" y1="0" y2="0"><stop offset=".45" stopColor={dark} /><stop offset="1" stopColor={warm} /></linearGradient>,
      ])}
      <radialGradient id="shvignette" cx=".4" cy=".6" r=".85"><stop offset=".55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".7" /></radialGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#shsky)" />
    <rect width="1600" height="900" fill="url(#shmoonglow)" />
    <g fill="#dfe8ff">{Array.from({ length: 34 }, (_, i) => <circle key={i} cx={(i * 211) % 1600} cy={(i * 97) % 330} r={i % 5 ? .9 : 1.7} opacity={.3 + (i % 4) * .15} />)}</g>
    <Forest y={600} scale={.9} fill="#1a2538" seed={2} count={12} />
    <rect y="420" width="1600" height="220" fill="url(#shmist)" />
    <Forest y={660} scale={1.2} fill="#141c28" seed={1} />
    <Forest y={720} scale={1.45} fill="#0f151d" seed={4} rim="shrimA" />
    <path d="M0 690 Q420 650 820 690 T1600 676 V900 H0Z" fill="url(#shground)" />
    <rect width="1600" height="900" fill="url(#shfireglow)" />
    <Forest y={860} scale={2.1} fill="#080b0e" seed={7} rim="shrimB" count={6} />
    <g fill="#2f4a22"><Fern x={150} y={830} s={1.3} /><Fern x={300} y={845} s={1.1} flip={-1} /><Fern x={700} y={850} s={1.2} />
      <Fern x={860} y={830} s={1} flip={-1} /><Fern x={1040} y={860} s={1.4} /></g>
    <g fill="#5f7d3a" opacity=".55"><Fern x={260} y={800} s={.9} /><Fern x={760} y={812} s={.8} flip={-1} /></g>
    <g fill="#4a3b2e"><ellipse cx="400" cy="802" rx="28" ry="13" /><ellipse cx="592" cy="806" rx="26" ry="12" /><ellipse cx="440" cy="818" rx="22" ry="10" /><ellipse cx="548" cy="820" rx="24" ry="10" /></g>
    <g fill="#ffb066" opacity=".35"><ellipse cx="410" cy="798" rx="16" ry="4" /><ellipse cx="580" cy="801" rx="15" ry="4" /></g>
    <g>
      <rect x="380" y="770" width="230" height="30" rx="15" fill="#5a3a22" transform="rotate(-8 495 785)" />
      <rect x="390" y="772" width="220" height="28" rx="14" fill="#6e472a" transform="rotate(9 500 786)" />
      <rect x="400" y="774" width="200" height="6" rx="3" fill="#c07a3e" opacity=".55" transform="rotate(9 500 786)" />
      <ellipse cx="604" cy="769" rx="12" ry="14" fill="#c08a58" transform="rotate(9 500 786)" />
    </g>
    <g>
      <rect x="232" y="772" width="8" height="22" rx="3" fill="#efe2cb" /><ellipse cx="236" cy="772" rx="20" ry="11" fill="#c8602e" /><circle cx="230" cy="768" r="2.5" fill="#ffe3c4" />
      <rect x="262" y="784" width="6" height="14" rx="3" fill="#efe2cb" /><ellipse cx="265" cy="784" rx="13" ry="7" fill="#b4542a" />
      <rect x="1010" y="786" width="7" height="18" rx="3" fill="#e9dcc6" /><ellipse cx="1013" cy="786" rx="16" ry="9" fill="#a24c28" />
    </g>
    <rect width="1600" height="900" fill="url(#shvignette)" />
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

/**
 * The scene: the recorded forest with the live Shyraq (poster at once, the video after the first
 * paint, never under reduced motion), or the drawn forest with the canvas Shyraq when the media is
 * missing. `mascot` is the canvas Shyraq for the drawn scene; the tap target over him is the same
 * button in both cases, placed over the recorded Shyraq when the recording shows.
 */
type ForestProps = {
  readingLight?: number; mascot?: ReactNode; finery?: ReactNode; label?: string; onMascot?: () => void; media?: SceneMedia | null;
};

export function ForestScene({ media = SHYRAK_ASSETS.forest, ...props }: ForestProps) {
  // A change of skin must not inherit playback or loading errors from the previous one.
  return <ForestStage key={media?.poster ?? "drawn"} media={media} {...props} />;
}

function ForestStage({ mascot, finery, label, onMascot, media, readingLight = 0 }: ForestProps) {
  const [poster, setPoster] = useState<"responsive" | "standard" | null>(() => media?.posterSet && !saveSceneData() ? "responsive" : "standard");
  const [sources, setSources] = useState<string[]>([]);
  const [video] = sources;
  const lastPosition = useRef(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!media) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let cancel: (() => void) | undefined;
    const update = () => {
      cancel?.();
      if (motion.matches) {
        setSources([]);
        setPlaying(false);
        lastPosition.current = 0;
      } else {
        cancel = afterFirstPaint(() => setSources(videoSources(media)));
      }
    };
    update();
    motion.addEventListener?.("change", update);
    return () => { cancel?.(); motion.removeEventListener?.("change", update); };
  }, [media]);
  const [portrait, setPortrait] = useState(() => matchMedia(PORTRAIT).matches);
  useEffect(() => {
    const query = matchMedia(PORTRAIT);
    const change = () => setPortrait(query.matches);
    query.addEventListener?.("change", change);
    return () => query.removeEventListener?.("change", change);
  }, []);
  const recorded = !!media && (poster || playing);
  return <div className="sh-scene" data-recorded={recorded || undefined}>
    {!recorded && <><Backdrop align={portrait ? "xMinYMax" : "xMidYMax"} /><Campfire /><Fireflies /></>}
    {media && poster && <img className="sh-scene-media" hidden={playing} src={media.poster}
      srcSet={poster === "responsive" ? media.posterSet : undefined}
      sizes={isIOSApp ? "3840px" : "(orientation: portrait) max(100vw, 70svh), max(100vw, 184svh)"}
      alt="" decoding="async" onError={e => setPoster(poster === "responsive" && !e.currentTarget.currentSrc.endsWith(media.poster) ? "standard" : null)} />}
    {media && video && <video key={video} className="sh-scene-media" data-playing={playing || undefined} src={video} autoPlay muted loop playsInline
      disablePictureInPicture preload="auto" aria-hidden="true"
      onLoadedMetadata={e => resumePicture(e.currentTarget, lastPosition.current)}
      onPlaying={e => { if (!e.currentTarget.seeking) setPlaying(true); }}
      onSeeked={e => { if (!e.currentTarget.paused && e.currentTarget.readyState >= 2) setPlaying(true); }}
      onError={e => {
        lastPosition.current = e.currentTarget.currentTime || lastPosition.current;
        setPlaying(false);
        setSources(rest => rest[0] === video ? rest.slice(1) : rest);
      }} />}
    {onMascot && <button type="button" className="sh-mascot" data-recorded={recorded || undefined} aria-label={label} onClick={onMascot}>
      <span className="sh-reading-glow" aria-hidden="true" style={{ opacity: readingLight }} />
      {!recorded && mascot}
      {finery}
    </button>}
  </div>;
}
