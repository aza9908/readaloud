import { useId } from "react";
import type { Gift, Outfit } from "./flameGifts";
import "./flameFinery.css";
import { RareCharm } from "./RareCharms";
import { MagicTrail } from "./MagicTrails";

type Charm = "bow" | "comet" | "scarf" | "wings" | "wreath";
const classicCharm = (id: Extract<Gift, { slot: "charm" }>["id"]): id is Charm =>
  ["bow", "comet", "scarf", "wings", "wreath"].includes(id);
function CharmArt({ id }: { id: Charm }) {
  const key = "spark" + useId().replace(/:/g, "");
  const fill = `url(#${key})`;
  const [hi,mid,shadow] = {
    bow: ["#fff6ad","#ff8959","#e72d50"], comet: ["#fff8ad","#ffbf37","#d17417"],
    scarf: ["#defff1","#36dbcb","#336aba"], wings: ["#e2faff","#87d7ff","#674cbe"],
    wreath: ["#fffbc2","#ffc555","#d98219"],
  }[id];
  const box = { bow: "0 0 100 54", comet: "0 0 88 82", scarf: "0 0 112 48", wings: "0 0 216 76", wreath: "0 0 120 40" }[id];
  return <svg className="xp-charm" aria-hidden="true" data-kind={id} viewBox={box} strokeLinejoin="round" strokeLinecap="round">
    <defs><linearGradient id={key} x1="0" y1="0" x2=".2" y2="1">
      <stop stopColor={hi}/><stop offset=".52" stopColor={mid}/><stop offset="1" stopColor={shadow}/>
    </linearGradient></defs>
    {id === "bow" && <>
      {[false,true].map(side => <g key={+side} transform={side ? "translate(100 0) scale(-1 1)" : ""}>
        <path fill={fill} stroke="#fff6b9" strokeWidth="2" d="M48 22Q5 -19 3 23Q1 62 48 32Z" />
        <path fill="#8c1325" d="M45 23L18 14L38 25L15 33L44 30Z" opacity=".58"/>
        <path fill="none" strokeWidth="3" stroke="#ffce9a" d="M9 16Q12 4 24 11" />
      </g>)}
      <rect x="40" y="16" width="20" height="22" rx="7" fill="#ffb22d" stroke="#ffe386" strokeWidth="2"/>
      <path fill="#fff4b8" d="M50 19L57 26L50 34L43 26Z"/>
    </>}
    {id === "comet" && <>
      <path d="M37 50Q27 12 84 4Q50 21 47 48Z" fill="#7adbd4" stroke="#fff7c1" strokeWidth="2"/>
      <path d="M33 51Q21 10 58 4Q31 18 43 44Z" fill={fill} stroke="#fff7c1" strokeWidth="2"/>
      <path d="M22 20L40 36L63 33L52 53L61 74L37 68L17 79L19 57L3 42L24 41Z" fill={fill} stroke="#fff4bd" strokeWidth="2"/>
      <path d="M34 38L48 49L38 63L24 52Z" fill="#147c89" stroke="#fff4c7" strokeWidth="3"/>
      <circle cx="34" cy="47" r="4" fill="#fff"/>
    </>}
    {id === "scarf" && <>
      <path fill={fill} opacity=".82" d="M6 14Q40 37 93 22Q102 19 111 6Q101 34 53 41Q13 40 6 14"/>
      <path fill={fill} stroke="#faffdd" strokeWidth="1.8" d="M1 2Q28 35 100 10Q68 38 30 28Q10 22 1 2Z"/>
      <path fill="#fffac6" d="M26 19Q57 28 92 14Q68 33 26 19M81 16L85 27L94 31L85 33L81 45L78 34L68 31L78 27Z"/>
      <path fill="#fff" d="M32 2L35 11L42 13L35 16L32 25L30 16L23 13L30 11Z"/>
    </>}
    {id === "wings" && [false,true].map(side => <g key={+side} transform={side ? "translate(216 0) scale(-1 1)" : ""}>
      <path fill={fill} strokeWidth="2" stroke="#fff7bf" d="M52 65Q53 29 34 23Q12 16 5 3Q-2 22 15 35L8 34Q11 50 26 52L18 54Q30 70 52 65Z"/>
      <path fill="none" stroke="#fff9c7" strokeWidth="3" d="M13 21Q23 34 33 37Q43 42 48 56M23 44L37 51"/>
      <path fill="#eea326" stroke="#ffeca1" strokeWidth="3" d="M50 51L61 61L52 72L41 62Z"/>
    </g>)}
    {id === "wreath" && <>
      {[false,true].map(side => <g key={+side} transform={side ? "translate(120 0) scale(-1 1)" : ""} fill={fill} stroke="#fff4ba">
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
    {outfit.glow && <MagicTrail id={outfit.glow} sample={sample} />}
    {outfit.charm && (classicCharm(outfit.charm) ? <CharmArt id={outfit.charm} /> :
      <RareCharm id={outfit.charm} sample={sample}/>)}
  </span>;
}
