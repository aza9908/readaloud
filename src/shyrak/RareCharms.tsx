import { useId, type ReactNode } from "react";
import "./rareCharms.css";

// Each jewel has a lit edge and a translucent centre. The large shapes
// frame the flame from outside, so the eyes can turn freely in the film.
const jewels = {
  wisps:    [60, "#ffef93", "#ff9946", "#ed3359"],
  crescent: [94, "#e8fffe", "#70dcff", "#5453d0"],
  polaris:  [98, "#fffbae", "#ffbd32", "#eb6217"],
  lotus:    [76, "#ffed9c", "#ff7b64", "#c82070"],
  orbit:    [62, "#f8dfff", "#ca90ff", "#5835cb"],
  cosmos:   [82, "#b5ffff", "#47c6ff", "#6743ee"],
  dragon:   [87, "#ffd675", "#ff7135", "#b62952"],
  crown:    [72, "#fff79b", "#ffc141", "#ed6813"],
} as const;
type RareId = keyof typeof jewels;

function Pair({ children, width }: { children: ReactNode; width: number }) {
  return <>{children}<g transform={`translate(${width} 0) scale(-1 1)`}>{children}</g></>;
}

function Glint({ x, y, r, color = "#fffbd9" }: { x: number; y: number; r: number; color?: string }) {
  return <g transform={`translate(${x} ${y}) scale(${r})`}>
    <path className="xp-glint" fill={color} d="M0-1Q.08-.09.8 0Q.08.09 0 1Q-.08.09-.8 0Q-.08-.09 0-1" />
  </g>;
}

export function RareCharm({ id, sample }: { id: RareId; sample: boolean }) {
  const k = "ch" + useId().replace(/:/g, "");
  const [h, high, mid, deep] = jewels[id];
  const pair = id === "wisps" || id === "cosmos" || id === "dragon";
  const w = sample || !pair ? 100 : id === "wisps" ? 160 : 210;
  const fill = `url(#${k})`;
  const gem = `url(#${k}gem)`;
  const rim = "#fff3ae";
  return <svg className="xp-charm xp-rare" data-kind={id} viewBox={`0 0 ${w} ${h}`}
    aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={k} x1=".22" x2=".64" y1="0" y2="1">
        <stop stopColor={high}/><stop offset=".42" stopColor={mid}/><stop offset="1" stopColor={deep}/>
      </linearGradient>
      <radialGradient id={k+"gem"} cx=".32" cy=".24" r=".8">
        <stop stopColor="#ffffff"/><stop offset=".24" stopColor={high}/>
        <stop offset=".57" stopColor={mid}/><stop offset=".91" stopColor={deep}/>
        <stop offset="1" stopColor={mid}/>
      </radialGradient>
    </defs>
    {id === "wisps" && <Pair width={w}>
      <g transform={sample ? "translate(7 0)" : "translate(0 2)"}>
        <g className="xp-wisp">
          <path fill={fill} stroke={rim} strokeWidth="1.3" d="M18 1C21 19 -9 33 10 51C28 67 49 44 33 29Q34 37 29 37C31 22 14 27 18 1Z"/>
          <path fill="#fff5a6" d="M18 25C19 31 9 38 14 47C23 61 36 39 22 35L22 41Z"/>
          <Glint x={22} y={43} r={9}/><Glint x={32} y={14} r={6}/>
        </g>
      </g>
    </Pair>}
    {id === "crescent" && <>
      <path fill={fill} stroke={rim} strokeWidth="2" d="M55 4A43 43 0 1 0 94 60A36 36 0 0 1 55 4Z"/>
      <path fill="#ffffff" opacity=".67" d="M44 9Q-6 38 32 78C-1 58 5 20 44 9Z"/>
      <path fill="#6860d7" opacity=".64" d="M34 50Q54 80 88 64Q53 89 34 50Z"/>
      <path fill="#ffbb39" stroke="#fff2a4" strokeWidth="2" d="M66 8L72 25L90 31L72 37L66 54L60 37L42 31L60 25Z"/>
      <Glint x={66} y={31} r={15}/><Glint x={25} y={57} r={6}/><Glint x={88} y={14} r={5}/>
    </>}
    {id === "polaris" && <>
      <path d="M50 1L62 36L97 49L62 61L50 97L38 61L3 49L38 36Z" fill={fill} stroke={rim} strokeWidth="2"/>
      <path d="M50 6V49L39 37ZM94 49H50L61 37ZM50 93V49L61 60ZM6 49H50L39 60Z" fill="#fffbce"/>
      <path d="M21 20L50 35L79 20L64 49L79 78L50 63L21 78L36 49Z" fill="#fff7bf"/>
      <path d="M50 26L72 49L50 72L28 49Z" fill="#0a8d96" stroke="#ffe97a" strokeWidth="2"/>
      <path d="M50 28L52 48L70 49L50 70L30 49Z" fill="#4ae2cf"/>
      <Glint x={48} y={47} r={13}/>
    </>}
    {id === "lotus" && <>
      <Pair width={w}>
        <path fill={fill} stroke={rim} strokeWidth="1.5" d="M49 69C23 73 6 59 2 38Q27 41 47 56Q20 37 23 13Q52 28 49 69Z"/>
        <path fill={high} d="M12 45L47 64Q22 60 12 45M28 24L48 57Q33 46 28 24"/>
      </Pair>
      <path fill={gem} stroke={rim} strokeWidth="2" d="M50 3Q19 39 50 68Q81 39 50 3Z"/>
      <path fill="#ffce58" d="M50 26Q34 48 50 61Q66 48 50 26"/>
      <Glint x={50} y={48} r={14}/><Glint x={14} y={23} r={5}/><Glint x={84} y={16} r={7}/>
    </>}
    {id === "orbit" && <>
      <path d="M4 15L25 35L51 14L70 43L95 31" stroke={deep} strokeWidth="4" fill="none"/>
      <path d="M4 15L25 35L51 14L70 43L95 31" stroke={rim} strokeWidth="2.2" fill="none"/>
      {[[4,15,4],[25,35,9],[51,14,12],[70,43,7],[95,31,4]].map(([x,y,r])=>
        <g key={x}><circle cx={x} cy={y} r={r} fill={gem} stroke="#fff8da" strokeWidth="1.6"/>
          <Glint x={x} y={y} r={r*1.3}/></g>)}
      <Glint x={31} y={8} r={5}/><Glint x={82} y={17} r={6}/>
    </>}
    {id === "cosmos" && <Pair width={w}>
      <g transform={sample ? "translate(1 1) scale(.93)" : ""}>
        <path d="M38 18Q20 29 2 81Q44 51 45 22" fill={fill} opacity=".82"/>
        <path d="M36 26Q19 58 9 70Q34 50 36 26M25 12Q3 35 2 57Q10 33 25 12" fill="#fff7cd"/>
        <path fill={gem} stroke={rim} strokeWidth="2" d="M37 2L43 16L54 23L41 28L35 41L30 27L17 20L31 15Z"/>
        <Glint x={36} y={21} r={12}/><Glint x={34} y={57} r={5}/><Glint x={9} y={22} r={4}/>
      </g>
    </Pair>}
    {id === "dragon" && <Pair width={w}>
      <g transform={sample ? "translate(1 6) scale(.81)" : ""}>
        <path fill={fill} stroke="#ffdda0" strokeWidth="1.6" d="M58 69Q29 53 35 17Q18 17 3 2Q-1 24 7 42Q21 38 21 59Q35 52 40 74Q47 68 58 75Z"/>
        <path fill="#a62458" opacity=".68" d="M6 10Q17 22 31 22Q28 43 42 58Q28 44 21 27L19 47Q18 32 6 10"/>
        <path fill="none" stroke="#ffd080" strokeWidth="3" d="M5 6Q19 20 35 19Q28 49 56 69M7 41Q8 28 15 22Q19 45 22 58"/>
        <path fill="#fffaac" d="M9 9Q31 19 39 9L36 19Q26 20 9 9Z"/>
        <path fill={gem} stroke={rim} strokeWidth="2" d="M50 53L60 67L49 80L38 66Z"/>
        <Glint x={49} y={65} r={9}/>
      </g>
    </Pair>}
    {id === "crown" && <>
      {/* An open sunburst lets the tip of the flame show through as it sways. */}
      <Pair width={w}>
        <path d="M50 59Q26 58 6 30Q20 41 34 40L24 13Q42 26 50 47" fill={fill} stroke="#ffeb92" strokeWidth="1.9"/>
        <path d="M8 30Q23 50 45 53L28 19Q42 35 49 53" fill="#fff6bf"/>
        <path d="M11 43Q25 62 50 62" fill="none" stroke="#c45a11" strokeWidth="3"/>
        <path d="M10 41Q25 59 50 60" fill="none" stroke={rim} strokeWidth="2"/>
        <Glint x={7} y={25} r={5}/><Glint x={24} y={9} r={6}/>
      </Pair>
      <path d="M50 1Q53 23 63 37L50 61L37 37Q47 23 50 1Z" fill={fill} stroke="#ffeb8a" strokeWidth="1.6"/>
      <path d="M50 7V44L43 35Z" fill="#fffde0"/>
      <path d="M50 28Q73 47 50 67Q27 47 50 28Z" fill="#087e93" stroke="#fff7b2" strokeWidth="2.3"/>
      <path d="M50 33L58 46L50 59L43 46Z" fill="#47f5d6"/>
      <Glint x={49} y={44} r={10}/>
    </>}
  </svg>;
}
