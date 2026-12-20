import { useId } from "react";
import "./magicTrails.css";

type TrailId = "notes" | "butterflies" | "fireflies" | "leaves" | "meteor" | "planets" | "phoenix" | "galaxy";
type Point = [x: number, y: number, scale: number, angle: number];

// Scene coordinates follow the flame's full head turn. Large pieces stay at the corners.
const scenes: Record<TrailId, Point[]> = {
  notes: [[12,35,.68,-16],[24,13,.42,14],[8,63,.45,14],[18,81,.53,-8],[81,18,.67,18],[92,41,.52,4],[90,66,.74,12]],
  butterflies: [[13,28,.91,-28],[18,79,.56,26],[86,26,.61,18],[90,63,.9,31],[35,10,.38,-9]],
  fireflies: [[10,31,.65,-15],[8,60,.92,24],[20,18,.44,-12],[24,84,.66,-24],[73,12,.76,14],[88,26,.94,30],[94,51,.61,8],[88,73,.72,-19],[77,86,.46,12]],
  leaves: [[22,19,.84,-39],[8,43,.54,23],[13,76,.74,-19],[78,14,.62,35],[91,41,.83,-27],[87,72,.45,17],[75,84,.64,58]],
  meteor: [[8,38,.86,0],[11,63,.43,0],[17,17,.53,0],[75,21,.8,0],[88,33,.47,0],[86,68,.88,0],[76,86,.45,0]],
  planets: [[17,22,1.04,-25],[9,59,.52,14],[20,79,.46,-13],[81,18,.72,23],[91,43,.42,19],[85,76,.94,26]],
  phoenix: [[15,26,.93,-34],[7,53,.53,-4],[16,79,.74,-25],[85,26,.93,34],[93,53,.53,4],[84,79,.74,25]],
  galaxy: [[16,22,.98,-25],[8,49,.46,28],[17,77,.7,23],[80,18,.55,16],[91,41,.64,-21],[85,74,1.05,-29]],
};

const previews: Record<TrailId, Point[]> = {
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
  notes: ["#c2ffff","#40dffa","#155ac3"],
  butterflies: ["#ffef82","#ff7398","#aa1db4"],
  fireflies: ["#ffffff","#eeff67","#78d91a"],
  leaves: ["#fff384","#ff9923","#dc3518"],
  meteor: ["#fff7a1","#ffbb35","#fa4b29"],
  planets: ["#affff0","#15d9d2","#4c40c9"],
  phoenix: ["#fff286","#ff6616","#d30541"],
  galaxy: ["#ffd3ff","#b354ff","#3734bc"],
};

function Motif({ id, i, paint }: { id: TrailId; i: number; paint: string }) {
  const alt = i % 2 === 1;
  switch (id) {
    case "notes":
      return <g fill={alt ? "#ff7394" : paint} stroke="#362363" strokeWidth=".85">
        <path d={alt ? "M1 3V-9Q10-6 6 0L4-4V5C4 10-7 12-6 6Q-5 3 1 3Z"
          : "M-6 3V-7L8-10V4C8 9-1 10 0 5Q1 2 5 2V-5L-3-3V6C-3 11-12 12-11 7Q-10 3-6 3Z"}/>
        <path d={alt ? "M-3 6L-1 5" : "M-8 7L-6 6M-4-6L6-8"} stroke="#fff" fill="none"/>
      </g>;
    case "butterflies":
      return <>
        <g className="mt-flutter">
          {[-1,1].map(side => <g key={side} transform={`scale(${side} 1)`}>
            <path fill={alt ? "#63f5ee" : paint} stroke="#542466" strokeWidth=".9"
              d="M0 1C2-8 14-12 11-3Q10 1 6 1C14 6 4 13 0 3Z"/>
            <path fill="#622393" d="M1 2Q3-4 8-5Q7-1 1 2L6 3Q6 7 4 6Z"/>
            <circle cx="9" cy="-4" r="1.1" fill="#fff"/>
            <circle cx="5" cy="4" r="1" fill="#ffdf39"/>
          </g>)}
        </g>
        <path stroke="#462450" d="M-3-5Q0-5 0 0Q0-5 3-5" fill="none"/>
        <ellipse rx="1.3" ry="4.8" fill="#392344"/>
      </>;
    case "fireflies":
      return <>
        <circle className="mt-light" cy="3" r="11" fill="#caff43" opacity=".27"/>
        <path d="M0 1C-10 4-11-10-5-6L0-2C8-12 13 2 0 1Z" fill="#8ef9ff" stroke="#236c78"/>
        <ellipse cy="3" rx="4.8" ry="6.1" fill={paint} stroke="#497129"/>
        <circle cy="-3.6" r="3.5" fill="#203b4c"/>
        <path d="M-2-4H-1M1-4H2" stroke="#fff"/>
      </>;
    case "leaves":
      return <g stroke="#97341c" strokeWidth=".77">
        <path fill={alt ? "#ffce29" : paint} d="M0 8L-8 6L-6 4L-10-2L-5-1L-6-6L-2-4L0-11L3-4L6-6L5 0L10-2L7 4L8 6Z"/>
        <path fill="none" d="M0 11V-6M-5 1L0 5L5 1"/>
      </g>;
    case "meteor":
      return <>
        <path d="M-4 0L22-19L10-5L27-16L3 7Z" fill="#39e6ff" stroke="#1964af" strokeWidth=".85"/>
        <path d="M-1 0L20-12L1 6Z" fill="#fff4a1"/>
        <path d="M-2-6L1-2L7-2L4 3L6 8L0 7L-4 11L-5 5L-10 2L-4 0Z" fill={paint} stroke="#a94226"/>
        <circle cx="-2" cy="2" r="2.2" fill="white"/>
      </>;
    case "planets":
      return <>
        <circle r="9.6" fill={alt ? "#ff8276" : paint} stroke="#412b72"/>
        <path d="M-8-2Q0 1 8-2M-6-6Q-1-4 4-5" fill="none" stroke={alt ? "#ffef92" : "#95fff0"} strokeWidth="1.5"/>
        {i % 3 === 0 ? <path d="M-9-3C-24 6 24 6 9-3Q18-2 14 2C10 8-10 8-14 2Q-18-2-9-3Z"
          fill="#ffdf60" stroke="#87401e" strokeWidth=".6"/> : <ellipse cx="3" cy="4" rx="3.4" ry="1.9" fill="#603178" opacity=".5"/>}
      </>;
    case "phoenix":
      return <g transform={i > 2 ? "scale(-1 1)" : undefined}>
        <path d="M-1 9Q-9 7-7-2L-4 1Q-8-8 2-12Q1-9 6-6L4-3L8-5Q9 5-1 9Z" fill={paint} stroke="#98213a" strokeWidth=".74"/>
        <path d="M-2 7Q-5 1-2-5L0-1L2-8Q8-2-2 7Z" fill="#ffdf48"/>
        <path d="M-6 13Q1 7 1-2" stroke="#813646" strokeWidth="1.2" fill="none"/>
        <path d="M1-6Q6-1 1 1Q-3 0 1-6Z" fill="#06c9e6" stroke="#6b318e" strokeWidth=".75"/>
      </g>;
    case "galaxy":
      return <>
        <g transform="scale(1 .67)">
          <g className="mt-spiral">
            {[0,120,240].map(angle => <path key={angle} transform={`rotate(${angle})`} fill={paint} stroke="#552590" strokeWidth=".48"
              d="M-1 2C-11-3-2-18 12-8C-5-13-6-1 2-2Z"/>)}
            <circle cx="12" cy="1" r="1.6" fill="#24c5fe"/>
            <circle cx="-7" cy="-11" r="1.35" fill="#ff9b2b"/>
          </g>
        </g>
        <path d="M0-7Q1-1 8 0Q1 1 0 7Q-1 1-8 0Q-1-1 0-7" fill="#fff7ae" stroke="#fd8b37" strokeWidth=".7"/>
      </>;
  }
}

export function MagicTrail({ id, sample }: { id: TrailId; sample: boolean }) {
  const key = "trail" + useId().replace(/:/g, "");
  const [hi, mid, lo] = ink[id];
  return <svg className="xp-aura magic-trail" data-kind={id} viewBox="0 0 100 100"
    aria-hidden="true" focusable="false" strokeLinejoin="round" strokeLinecap="round">
    <defs><linearGradient id={key} x1="0" y1="0" x2=".37" y2="1">
      <stop stopColor={hi}/><stop offset=".5" stopColor={mid}/><stop offset="1" stopColor={lo}/>
    </linearGradient></defs>
    {(sample ? previews : scenes)[id].map(([x,y,s,angle], i) =>
      <g key={i} transform={`translate(${x} ${y}) scale(${s}) rotate(${angle})`}>
        <g className="mt-float" style={{ animationDelay: `-${i * 1.17}s` }}>
          <Motif id={id} i={i} paint={`url(#${key})`} />
        </g>
      </g>)}
  </svg>;
}
