import { useId } from "react";
import "./magicTrails.css";

import type { Outfit } from "./flameGifts";

type TrailId = NonNullable<Outfit["glow"]>;
type Point = [x: number, y: number, scale: number, angle: number];

// A small cluster in the distance and one closer accent. Leave space for
// the flame's full turn, the headpiece above it and wide wings at its base.
const scenes: Record<TrailId, Point[]> = {
  stars: [[13,27,.82,-8],[20,18,.35,12],[88,37,.56,8],[94,50,.25,13]],
  aurora: [[12,32,.47,0],[89,19,.36,0]],
  snow: [[15,22,.58,18],[7,42,.32,4],[87,32,.72,-9],[90,54,.35,13]],
  blossom: [[13,24,.86,-16],[7,39,.58,42],[86,19,.45,24],[92,38,.72,-36]],
  rainbow: [[14,30,.34,-5],[91,36,.42,0]],
  notes: [[12,28,.57,-16],[21,16,.32,14],[92,41,.39,8]],
  butterflies: [[13,28,.7,-26],[89,22,.45,20],[94,35,.25,16]],
  fireflies: [[10,32,.49,-15],[15,21,.25,24],[88,25,.58,30],[94,53,.29,8]],
  leaves: [[14,20,.57,-39],[7,39,.34,23],[90,38,.5,35],[86,19,.23,-27]],
  meteor: [[9,33,.6,0],[8,49,.31,0],[86,26,.45,0]],
  planets: [[15,24,.68,-25],[85,17,.38,14],[93,31,.21,-13]],
  phoenix: [[12,29,.71,-28],[8,47,.35,-10],[89,20,.52,26]],
  galaxy: [[14,25,.75,-24],[89,39,.41,12]],
};

const previews: Record<TrailId, Point[]> = {
  stars: [[35,50,3.85,-9],[75,27,1.8,9],[69,75,1.36,0]],
  aurora: [[28,26,1.6,-6],[77,68,1.2,0]],
  snow: [[39,51,3.5,10],[78,29,1.65,0],[76,72,1.08,23]],
  blossom: [[35,44,3.7,1],[70,65,2.5,75]],
  rainbow: [[12,74,1,0],[84,70,1.15,0]],
  notes: [[34,45,3,-15],[75,60,2,10]],
  butterflies: [[38,52,3.05,-19],[79,29,1.54,26]],
  fireflies: [[36,45,3.1,-13],[74,62,2,20]],
  leaves: [[34,42,2.8,-27],[71,60,2.15,24]],
  meteor: [[27,54,2.04,0],[62,76,1.17,0]],
  planets: [[42,54,2.78,-28],[81,24,1.2,13]],
  phoenix: [[46,47,3.25,31]],
  galaxy: [[50,50,3.06,-29]],
};
const ink: Record<TrailId, [string, string, string]> = {
  stars: ["#fffecd","#ffdd65","#ff982b"],
  aurora: ["#f0fffe","#6ef7da","#9485ff"],
  snow: ["#fffaff","#94e4ff","#58adf3"],
  blossom: ["#fff5e9","#ffacc0","#f9558d"],
  rainbow: ["#ffffcd","#fff5bc","#f79853"],
  notes: ["#c2ffff","#40dffa","#155ac3"],
  butterflies: ["#ffef82","#ff7398","#aa1db4"],
  fireflies: ["#ffffff","#eeff67","#78d91a"],
  leaves: ["#fff384","#ff9923","#dc3518"],
  meteor: ["#fff7a1","#ffbb35","#fa4b29"],
  planets: ["#affff0","#15d9d2","#4c40c9"],
  phoenix: ["#fff286","#ff6616","#d30541"],
  galaxy: ["#ffd3ff","#b354ff","#3734bc"],
};

const star = "M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10Z";

function Motif({ id, i, paint }: { id: TrailId; i: number; paint: string }) {
  const alt = i % 2 === 1;
  switch (id) {
    case "stars":
    case "aurora":
    case "rainbow":
      return <>
        <path fill={paint} d={star}/>
        <path fill="#fffde0" transform="scale(.53)" d={star}/>
      </>;
    case "snow":
      return <g fill="none" stroke={paint} strokeWidth="1.55">
        {[0,60,120].map(deg => <path key={deg} transform={`rotate(${deg})`}
          d="M0-9V9M-3-7L0-4L3-7M-3 7L0 4L3 7"/>)}
      </g>;
    case "blossom":
      return <>
        <path fill={paint} d="M-5 7Q-10-4-1-7L2-4L4-6C10-3 7 6-5 7Z"/>
        <path fill="#fff0dc" opacity=".72" d="M-4 6Q2 2 3-2Q3 3-4 6"/>
      </>;
    case "notes":
      return <g fill={alt ? "#ff7394" : paint} stroke="#fff9d4" strokeWidth=".56">
        <path d={alt ? "M1 3V-9Q10-6 6 0L4-4V5C4 10-7 12-6 6Q-5 3 1 3Z"
          : "M-6 3V-7L8-10V4C8 9-1 10 0 5Q1 2 5 2V-5L-3-3V6C-3 11-12 12-11 7Q-10 3-6 3Z"}/>
        <path d={alt ? "M-3 6L-1 5" : "M-8 7L-6 6M-4-6L6-8"} stroke="#fff" fill="none"/>
      </g>;
    case "butterflies":
      return <>
        <g className="mt-flutter">
          {[-1,1].map(side => <g key={side} transform={`scale(${side} 1)`}>
            <path fill={alt ? "#63f5ee" : paint} stroke="#ffdaa4" strokeWidth=".65"
              d="M0 1C2-8 14-12 11-3Q10 1 6 1C14 6 4 13 0 3Z"/>
            <path fill="#863b99" opacity=".72" d="M1 2Q3-4 8-5Q7-1 1 2L6 3Q6 7 4 6Z"/>
            <circle cx="9" cy="-4" r="1.1" fill="#fff"/>
            <circle cx="5" cy="4" r="1" fill="#ffdf39"/>
          </g>)}
        </g>
        <path stroke="#462450" d="M-3-5Q0-5 0 0Q0-5 3-5" fill="none"/>
        <ellipse rx="1.3" ry="4.8" fill="#392344"/>
      </>;
    case "fireflies":
      return <>
        <path d="M0 1C-10 4-11-10-5-6L0-2C8-12 13 2 0 1Z" fill="#affffa" fillOpacity=".7" stroke="#eaffcb" strokeWidth=".55"/>
        <ellipse cy="3" rx="4.8" ry="6.1" fill={paint} stroke="#f8ffbc" className="mt-light"/>
        <circle cy="-3.6" r="3.5" fill="#203b4c"/>
        <path d="M-2-4H-1M1-4H2" stroke="#fff"/>
      </>;
    case "leaves":
      return <g stroke="#ffdc89" strokeWidth=".7">
        <path fill={alt ? "#ffce29" : paint} d="M0 8L-8 6L-6 4L-10-2L-5-1L-6-6L-2-4L0-11L3-4L6-6L5 0L10-2L7 4L8 6Z"/>
        <path fill="none" d="M0 11V-6M-5 1L0 5L5 1"/>
      </g>;
    case "meteor":
      return <>
        <path d="M-4 0L22-19L10-5L27-16L3 7Z" fill="#99f8ff" opacity=".57"/>
        <path d="M-1 0L20-12L1 6Z" fill="#fff4a1"/>
        <path d="M-2-6L1-2L7-2L4 3L6 8L0 7L-4 11L-5 5L-10 2L-4 0Z" fill={paint} stroke="#ffedb6"/>
        <circle cx="-2" cy="2" r="2.2" fill="white"/>
      </>;
    case "planets":
      return <>
        <circle r="9.6" fill={alt ? "#ff8276" : paint} stroke="#c4f3ff" strokeWidth=".7"/>
        <path d="M-8-2Q0 1 8-2M-6-6Q-1-4 4-5" fill="none" stroke={alt ? "#ffef92" : "#95fff0"} strokeWidth="1.5"/>
        {i % 3 === 0 ? <path d="M-9-3C-24 6 24 6 9-3Q18-2 14 2C10 8-10 8-14 2Q-18-2-9-3Z"
          fill="#ffdf60" stroke="#87401e" strokeWidth=".6"/> : <ellipse cx="3" cy="4" rx="3.4" ry="1.9" fill="#603178" opacity=".5"/>}
      </>;
    case "phoenix":
      return <g transform={i > 1 ? "scale(-1 1)" : undefined}>
        <path d="M-1 9Q-9 7-7-2L-4 1Q-8-8 2-12Q1-9 6-6L4-3L8-5Q9 5-1 9Z" fill={paint} stroke="#ffb441" strokeWidth=".7"/>
        <path d="M-2 7Q-5 1-2-5L0-1L2-8Q8-2-2 7Z" fill="#ffdf48"/>
        <path d="M-6 13Q1 7 1-2" stroke="#813646" strokeWidth="1.2" fill="none"/>
        <path d="M1-6Q6-1 1 1Q-3 0 1-6Z" fill="#06c9e6" stroke="#6b318e" strokeWidth=".75"/>
      </g>;
    case "galaxy":
      return <>
        <g transform="scale(1 .67)">
          <g className="mt-spiral">
            {[0,120,240].map(angle => <path key={angle} transform={`rotate(${angle})`} fill={paint} stroke="#ebabff" strokeWidth=".42"
              d="M-1 2C-11-3-2-18 12-8C-5-13-6-1 2-2Z"/>)}
            <circle cx="12" cy="1" r="1.6" fill="#24c5fe"/>
            <circle cx="-7" cy="-11" r="1.35" fill="#ff9b2b"/>
          </g>
        </g>
        <path d="M0-7Q1-1 8 0Q1 1 0 7Q-1 1-8 0Q-1-1 0-7" fill="#fff7ae" stroke="#fd8b37" strokeWidth=".7"/>
      </>;
  }
}

// Keep the collection icons bold. On the character, fade each band into the
// air before reaching the brim. A second, dimmer fold gives the aurora depth.
function Ribbon({ id, sample, paint }: { id: TrailId; sample: boolean; paint: string }) {
  if (id === "aurora") return sample ?
    <path fill="none" stroke={paint} strokeWidth="7"
      d="M11 41Q29 60 46 40T89 27M11 56Q29 75 46 55T89 42M11 71Q29 90 46 70T89 57"/> :
    <g className="mt-waves" fill={paint}>
      <path d="M4 50C19 24-2 15 28 6C5 25 22 31 4 50Z"/>
      <path opacity=".54" d="M7 53C26 22 4 29 27 14C17 25 26 37 7 53Z"/>
      <path opacity=".7" d="M76 9C112 27 83 29 97 52C76 36 101 29 76 9Z"/>
    </g>;
  if (id !== "rainbow") return null;
  return <g fill="none" strokeWidth={sample ? 5.1 : 1.35} opacity={sample ? 1 : .69}>
    {["#ff9581","#ffe492","#85efc1","#7adfff","#b1a6ff","#fcaee2"].map((color, i) =>
      <path key={i} stroke={color} d={sample ?
        `M${7+5*i} 71a${43-5*i} ${43-5*i} 0 0 1 ${86-10*i} 0` :
        `M${3+1.28*i} 47Q${5+1.2*i} ${23+i} 25 ${12+i*1.55}M${97-1.28*i} 47Q${95-1.2*i} ${23+i} 75 ${12+i*1.55}`}/>)}
  </g>;
}

const flecks = [[6,53,1.1],[9,39,.43],[17,36,.62],[20,13,1],[24,22,.47],
  [82,24,.8],[91,15,.53],[94,46,1.1],[90,51,.57],[84,83,.72],[19,86,.53]];

export function MagicTrail({ id, sample }: { id: TrailId; sample: boolean }) {
  const key = "trail" + useId().replace(/:/g, "");
  const [hi, mid, lo] = ink[id];
  const paint = `url(#${key})`;
  return <svg className="xp-aura magic-trail" data-kind={id} viewBox="0 0 100 100"
    aria-hidden="true" focusable="false" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <linearGradient id={key} x1="0" y1="0" x2=".37" y2="1">
        <stop stopColor={hi}/><stop offset=".5" stopColor={mid}/><stop offset="1" stopColor={lo}/>
      </linearGradient>
      {!sample && <radialGradient id={key+"light"}>
        <stop stopColor={hi} stopOpacity=".81"/>
        <stop offset=".31" stopColor={mid} stopOpacity=".42"/>
        <stop offset="1" stopColor={lo} stopOpacity="0"/>
      </radialGradient>}
    </defs>
    <Ribbon id={id} sample={sample} paint={paint}/>
    {!sample && flecks.map(([x,y,r], i) =>
      <g key={i} transform={`translate(${x} ${y}) scale(${r})`}>
        <g className="mt-twinkle" style={{animationDelay: `-${i * .83}s`}}>
          <circle r="4.8" fill={`url(#${key}light)`}/>
          <path d={star} fill={hi} transform="scale(.29)"/>
        </g>
      </g>)}
    {(sample ? previews : scenes)[id].map(([x,y,s,angle], i) =>
      <g key={i} transform={`translate(${x} ${y}) scale(${s}) rotate(${angle})`}>
        <g className="mt-float" style={{ animationDelay: `-${i * 1.63}s` }}>
          {!sample && <circle r={id === "fireflies" ? 22 : 16} fill={`url(#${key}light)`}/>}
          <Motif id={id} i={i} paint={paint} />
        </g>
      </g>)}
  </svg>;
}
