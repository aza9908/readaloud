import { useId } from "react";
import type { Gift, Outfit } from "./flameGifts";
import "./flameFinery.css";
import { RareCharm } from "./RareCharms";
import { MagicTrail } from "./MagicTrails";

const palettes = {
  stars: ["#fff1a3", "#ffb335"],
  aurora: ["#6cffe3", "#8b8aff"],
  snow: ["#edfaff", "#78d6ff"],
  blossom: ["#ffd2e1", "#ff759e"],
  rainbow: ["#edacff", "#83effe"],
};
type Aura = keyof typeof palettes;

// The centre stays clear throughout the filmed head turn, including at both profiles.
function AuraArt({ id, sample }: { id: Aura; sample: boolean }) {
  const [light, deep] = palettes[id];
  const colors = id === "rainbow" ? ["#ffac67", "#fff79c", "#83ffcf", "#7cdfef", "#ad96ff", "#ff9ac6"] : [light, deep];
  const points = sample ? [[25, 35], [62, 60], [72, 17], [29, 79]] :
    [[9, 54], [82, 23], [21, 24], [79, 82], [6, 68], [92, 54], [33, 10], [64, 11], [19, 80], [91, 69], [12, 37], [88, 37]];
  return <svg viewBox="0 0 100 100" className="xp-aura" data-kind={id} aria-hidden="true">
    {id === "rainbow" && colors.map((color, i) => <path key={i} stroke={color}
      fill="none" strokeLinecap="round" strokeWidth={sample ? 5 : 1.4}
      opacity={sample ? 1 : .84} d={sample ? `M${6+5*i} 73a${44-5*i} ${44-5*i} 0 0 1 ${88-10*i} 0` :
        `M${i*1.5} ${47+i*2}Q10 ${19+i*2} 35 ${14+i*2}M${100-i*1.5} ${47+i*2}Q90 ${19+i*2} 65 ${14+i*2}`}/>)}
    {id === "aurora" && [0,1,2].map(i => <path key={i} fill="none" stroke={i === 1 ? deep : light}
      strokeWidth={sample ? 6 : 2.3} opacity={sample ? .92 : .65} strokeLinecap="round"
      d={sample ? `M10 ${44+i*10}Q25 ${61+i*10} 46 ${40+i*10}T90 ${26+i*10}` :
        `M${4+i*4} ${56+i*4}q10 -14 2 -24t7 -22M${96-i*4} ${54+i*5}q-10 -14 -2 -24t-7 -22`}/>)}
    {points.map(([x,y], i) => <g key={i} transform={`translate(${x} ${y}) scale(${sample ? (i < 2 ? 3.5 : 1.7) : (i % 3 === 0 ? .77 : .42)})`}>
      <g className="xp-mote" style={{ animationDelay: -(i * 1.37) + "s", color: colors[i % colors.length] }}>
        {id === "snow" ? <g stroke="currentColor" strokeWidth={1.7} fill="none" strokeLinecap="round">
          {[0,60,120].map(deg => <path key={deg} transform={`rotate(${deg})`} d="M0 -8V8 M-3 -6L0 -4L3 -6 M-3 6L0 4L3 6"/>)}
        </g> : id === "blossom" ? <path fill="currentColor" d="M-4 5Q-8 -8 1 -7L3 -4L6 -5Q10 3 -4 5Z"/> :
          <path fill="currentColor" d="M0 -8Q1 -1 6 0Q1 1 0 8Q-1 1 -6 0Q-1 -1 0 -8Z"/>}
        <circle r="1.35" fill="#fffdea" />
      </g>
    </g>)}
  </svg>;
}

type Charm = "bow" | "comet" | "scarf" | "wings" | "wreath";
const classicCharm = (id: Extract<Gift, { slot: "charm" }>["id"]): id is Charm =>
  ["bow", "comet", "scarf", "wings", "wreath"].includes(id);
const classicAura = (id: Extract<Gift, { slot: "glow" }>["id"]): id is Aura => id in palettes;
function CharmArt({ id }: { id: Charm }) {
  const key = useId().replace(/:/g, "");
  const fill = `url(#${key})`;
  const [hi,mid,shadow] = {
    bow: ["#ff9982","#f2394f","#a11139"], comet: ["#fff8ad","#ffbf37","#d17417"],
    scarf: ["#69f4da","#00a298","#115866"], wings: ["#e2faff","#87d7ff","#674cbe"],
    wreath: ["#fffbc2","#ffc555","#d98219"],
  }[id];
  const box = { bow: "0 0 100 54", comet: "0 0 88 82", scarf: "0 0 112 48", wings: "0 0 216 76", wreath: "0 0 120 40" }[id];
  return <svg className="xp-charm" aria-hidden="true" data-kind={id} viewBox={box} strokeLinejoin="round" strokeLinecap="round">
    <defs><linearGradient id={key} x1="0" y1="0" x2=".2" y2="1">
      <stop stopColor={hi}/><stop offset=".52" stopColor={mid}/><stop offset="1" stopColor={shadow}/>
    </linearGradient></defs>
    {id === "bow" && <>
      {[false,true].map(side => <g key={+side} transform={side ? "translate(100 0) scale(-1 1)" : ""}>
        <path fill={fill} stroke="#791d27" strokeWidth="2" d="M48 22Q5 -19 3 23Q1 62 48 32Z" />
        <path fill="#8c1325" d="M45 23L18 14L38 25L15 33L44 30Z" opacity=".58"/>
        <path fill="none" strokeWidth="3" stroke="#ffce9a" d="M9 16Q12 4 24 11" />
      </g>)}
      <rect x="40" y="16" width="20" height="22" rx="7" fill="#ffb22d" stroke="#881f23" strokeWidth="2"/>
      <path fill="#fff4b8" d="M50 19L57 26L50 34L43 26Z"/>
    </>}
    {id === "comet" && <>
      <path d="M37 50Q27 12 84 4Q50 21 47 48Z" fill="#7adbd4" stroke="#005c68" strokeWidth="2"/>
      <path d="M33 51Q21 10 58 4Q31 18 43 44Z" fill={fill} stroke="#882c0a" strokeWidth="2"/>
      <path d="M22 20L40 36L63 33L52 53L61 74L37 68L17 79L19 57L3 42L24 41Z" fill={fill} stroke="#943d16" strokeWidth="2"/>
      <path d="M34 38L48 49L38 63L24 52Z" fill="#147c89" stroke="#fff4c7" strokeWidth="3"/>
      <circle cx="34" cy="47" r="4" fill="#fff"/>
    </>}
    {id === "scarf" && <>
      <path d="M86 13Q106 16 110 36L99 34L93 43L78 20Z" fill={fill} stroke="#103e50" strokeWidth="2"/>
      <path d="M7 3Q48 18 96 3Q108 9 99 21Q50 36 8 21Q-3 15 7 3Z" fill={fill} stroke="#103e50" strokeWidth="2"/>
      <path d="M18 7L16 22M27 9L25 25M70 11L74 26M79 9L83 24" strokeWidth="4" stroke="#ffdc85"/>
      <ellipse cx="92" cy="14" rx="11" ry="12" fill={fill} stroke="#103e50" strokeWidth="2"/>
    </>}
    {id === "wings" && [false,true].map(side => <g key={+side} transform={side ? "translate(216 0) scale(-1 1)" : ""}>
      <path fill={fill} strokeWidth="2" stroke="#3c3067" d="M52 65Q53 29 34 23Q12 16 5 3Q-2 22 15 35L8 34Q11 50 26 52L18 54Q30 70 52 65Z"/>
      <path fill="none" stroke="#fff9c7" strokeWidth="3" d="M13 21Q23 34 33 37Q43 42 48 56M23 44L37 51"/>
      <path fill="#eea326" stroke="#ffeca1" strokeWidth="3" d="M50 51L61 61L52 72L41 62Z"/>
    </g>)}
    {id === "wreath" && <>
      {[false,true].map(side => <g key={+side} transform={side ? "translate(120 0) scale(-1 1)" : ""} fill={fill} stroke="#9e5214">
        <path d="M5 7Q25 35 60 30" strokeWidth="4" fill="none"/>
        {[0,1,2,3].map(n => <path key={n} transform={`translate(${2+n*13} ${3+n*10-n*n*1.3}) rotate(${-n*10})`}
          d="M13 16Q-3 14 1 1Q15 4 13 16ZM14 15Q9 1 19 -2Q23 12 14 15Z"/>)}
      </g>)}
      <path fill="#23b4ae" stroke="#fff1ad" strokeWidth="3" d="M60 17L71 27L60 38L49 27Z"/>
    </>}
  </svg>;
}

export function FlameFinery({ outfit, sample = false }: { outfit: Outfit; sample?: boolean }) {
  return <span aria-hidden="true" className={sample ? "xp-sample" : "xp-finery"}>
    {outfit.glow && (classicAura(outfit.glow) ? <AuraArt id={outfit.glow} sample={sample} /> :
      <MagicTrail id={outfit.glow} sample={sample} />)}
    {outfit.charm && (classicCharm(outfit.charm) ? <CharmArt id={outfit.charm} /> :
      <RareCharm id={outfit.charm} sample={sample}/>)}
  </span>;
}
