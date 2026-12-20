import { useId, type ReactNode } from "react";
import "./rareCharms.css";

type RareId = "cat" | "headphones" | "pirate" | "wizard" | "dino" | "cosmos" | "dragon" | "crown";
const art = {
  cat: [58, "#ffdaaf", "#f78a40", "#a54330"],
  headphones: [90, "#80fff4", "#208acf", "#2b408f"],
  pirate: [57, "#677ca5", "#343b67", "#17172d"],
  wizard: [90, "#ada2ff", "#7958d9", "#342385"],
  dino: [53, "#c1ff74", "#35cc8c", "#108075"],
  cosmos: [90, "#ffffff", "#9de2f4", "#3d79ba"],
  dragon: [70, "#ffbe78", "#f05553", "#aa224b"],
  crown: [59, "#fff8ba", "#ffbd33", "#c65a13"],
} as const;

function Pair({ children, width = 100 }: { children: ReactNode; width?: number }) {
  return <>{children}<g transform={`translate(${width} 0) scale(-1 1)`}>{children}</g></>;
}

function Twinkle({ x, y, r }: { x: number; y: number; r: number }) {
  return <path fill="#fff8c1" transform={`translate(${x} ${y}) scale(${r})`}
    d="M0-1Q.15-.1.8 0Q.15.1 0 1Q-.15.1-.8 0Q-.15-.1 0-1" />;
}

export function RareCharm({ id, sample }: { id: RareId; sample: boolean }) {
  const key = "rc" + useId().replace(/:/g, "");
  const [height, light, mid, deep] = art[id];
  const fill = "url(#" + key + ")";
  const ink = "#39223d";
  const gold = "#ffcf53";
  // Fold the wide wings and pack closer together on the little collection cards.
  const width = sample ? 100 : id === "dragon" ? 208 : id === "cosmos" ? 200 : 100;
  return <svg className="xp-charm xp-rare" data-kind={id} viewBox={`0 0 ${width} ${height}`}
    aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={key} x1=".24" x2=".45" y1="0" y2="1">
        <stop stopColor={light} /><stop offset=".56" stopColor={mid}/><stop offset="1" stopColor={deep}/>
      </linearGradient>
    </defs>

    {id === "cat" && <>
      <Pair>
        <path d="M8 54Q-2 34 8 7Q12-6 39 23L42 38Z" fill={fill} stroke="#76332a" strokeWidth="2.7"/>
        <path d="M13 44Q8 32 14 15Q23 18 32 31L23 31L25 35Z" fill="#fa8596" stroke="#fff1c3" strokeWidth="4"/>
        <path d="M12 7Q15 6 21 11" stroke="#fff5d5" strokeWidth="3" fill="none"/>
      </Pair>
      <path d="M9 53Q48 17 91 53" fill="none" stroke="#813329" strokeWidth="10"/>
      <path d="M9 52Q48 16 91 52" fill="none" stroke="#ffc479" strokeWidth="6"/>
      <path d="M50 43C31 31 46 24 50 31C54 24 69 31 50 43" fill="#fa527e" stroke="#ac2645" strokeWidth="2"/>
    </>}

    {id === "headphones" && <>
      <path d="M10 63C2-14 98-14 90 63" fill="none" stroke={ink} strokeWidth="13"/>
      <path d="M10 63C2-14 98-14 90 63" fill="none" stroke={fill} strokeWidth="8"/>
      <path d="M27 14Q38 5 53 7" fill="none" stroke="#edffff" strokeWidth="3"/>
      <Pair>
        <g transform={sample ? "translate(0 -4)" : "translate(-10 -4)"}>
          <rect x="9" y="48" width="16" height="43" rx="8" fill="#3a3073" stroke={ink} strokeWidth="2.6"/>
          <rect x="1" y="52" width="17" height="35" rx="8" fill={fill} stroke={ink} strokeWidth="2.6"/>
          <path d="M6 59V71" stroke="#c6feff" strokeWidth="3"/>
          <circle cx="11" cy="72" r="5" fill={gold} stroke={ink} strokeWidth="1.8"/>
        </g>
      </Pair>
    </>}

    {id === "pirate" && <>
      <path d="M14 54L14 40L86 40L89 50Q54 46 14 54" fill="#cf3046" stroke="#681d2a" strokeWidth="3"/>
      <path d="M12 48Q0 35 2 18Q16 30 25 15Q49-11 75 15Q84 30 98 18Q99 33 88 48Q43 41 12 48Z" fill={fill} stroke={ink} strokeWidth="3"/>
      <path d="M6 25Q17 35 29 17Q49-5 71 17Q82 35 94 25" fill="none" stroke={gold} strokeWidth="3"/>
      <path d="M36 40L62 24M39 24L65 40" stroke="#ffdfac" strokeWidth="4"/>
      <path d="M44 39L44 34C30 30 37 13 50 13C63 13 70 30 56 34V39Z" fill="#fff0ce" stroke={ink} strokeWidth="2"/>
      <Pair><circle cx="45" cy="26" r="3.7" fill={ink}/></Pair>
      <path d="M49 38V35M53 38V35" stroke={ink} strokeWidth="2"/>
    </>}

    {id === "wizard" && <>
      <path d="M22 65Q23 28 59 9Q75 2 89 24L66 20Q55 31 79 64Z" fill={fill} stroke={ink} strokeWidth="3"/>
      <ellipse cx="50" cy="70" rx="48" ry="12" fill={fill} stroke={ink} strokeWidth="3"/>
      <path d="M24 52Q45 62 72 53L78 64Q51 73 21 63Z" fill={gold} stroke="#974327" strokeWidth="2"/>
      <path d="M51 30Q36 44 58 44Q42 56 39 41Q38 32 51 30" fill={gold}/>
      <circle cx="87" cy="25" r="6" fill={gold} stroke="#9d4823" strokeWidth="2"/>
      <Twinkle x={62} y={17} r={5}/><Twinkle x={60} y={47} r={5}/>
      <Twinkle x={34} y={50} r={3}/>
      <path d="M50 55L58 63L50 71L42 63Z" fill="#4de8d7" stroke="#663574" strokeWidth="2"/>
    </>}

    {id === "dino" && <>
      <Pair>
        <path d="M4 43Q-5 7 30 32L41 28Q50 29 46 41Z" fill="#ff9639" stroke="#914020" strokeWidth="2.8"/>
        <path d="M14 31Q11-10 40 23L40 36Z" fill={gold} stroke="#914020" strokeWidth="2.8"/>
      </Pair>
      <path d="M31 27Q49-24 69 27Z" fill="#ff763e" stroke="#914020" strokeWidth="3"/>
      <path d="M2 47Q45-8 98 47Q51 31 2 47Z" fill={fill} stroke="#125650" strokeWidth="3"/>
      <Pair><circle cx="32" cy="34" r="3.3" fill="#0b8877"/><circle cx="40" cy="29" r="2" fill="#fff38e"/></Pair>
      <path d="M44 10L48 6" stroke="#ffd58d" strokeWidth="3"/>
    </>}

    {id === "cosmos" && <Pair width={width}>
      <g transform={sample ? "translate(5 0)" : "translate(3 0)"}>
        <path d="M16 29Q-1 36-2 58L17 49Z" fill="#fa645f" stroke={ink} strokeWidth="3"/>
        <g className="xp-jet">
          <path d="M12 58Q6 71 22 89Q38 74 32 58" fill="#3bcaff" stroke="#355ace" strokeWidth="2"/>
          <path d="M17 58Q15 68 22 79Q30 66 27 58" fill="#fff8bc"/>
        </g>
        <path d="M11 59L14 42L30 42L33 59Z" fill="#644f88" stroke={ink} strokeWidth="3"/>
        <path d="M9 49Q2 21 22 2Q42 21 35 49Z" fill={fill} stroke={ink} strokeWidth="3"/>
        <path d="M12 17Q14 9 22 3Q30 10 32 17Z" fill="#ff595e" stroke={ink} strokeWidth="2"/>
        <circle cx="22" cy="32" r="9" fill="#1860ab" stroke={gold} strokeWidth="3"/>
        <Twinkle x={21} y={31} r={6}/>
        <Twinkle x={4} y={75} r={5}/>
      </g>
    </Pair>}

    {id === "dragon" && <Pair width={width}>
      <path d="M48 63Q31 43 30 12L2 1Q3 21 5 40Q17 37 21 56Q33 49 38 68Z" fill={fill} stroke="#631f47" strokeWidth="3"/>
      <path d="M5 39Q7 24 16 11Q14 34 22 54Q20 33 25 20Q28 52 46 63L36 29L31 10L2 1Z" fill="#ffc85c" stroke="#822334" strokeWidth="2"/>
      <path d="M8 6L26 12" stroke="#fff1c3" strokeWidth="3"/>
      <path d="M34 59L41 51L49 59L43 68Z" fill="#14ccbf" stroke={gold} strokeWidth="3"/>
    </Pair>}

    {id === "crown" && <>
      <defs>
        <linearGradient id={key+"band"} x1="0" x2="1" y1=".1" y2="0">
          <stop stopColor="#ab4d0c"/><stop offset=".14" stopColor="#ffbb2b"/>
          <stop offset=".32" stopColor="#fffcd2"/><stop offset=".48" stopColor="#ffda49"/>
          <stop offset=".75" stopColor="#f49613"/><stop offset=".9" stopColor="#ffdf72"/><stop offset="1" stopColor="#b4480f"/>
        </linearGradient>
        <radialGradient id={key+"stone"} cx=".35" cy=".3" r=".68">
          <stop stopColor="#c7fff9"/><stop offset=".38" stopColor="#27e4d5"/><stop offset="1" stopColor="#03667c"/>
        </radialGradient>
      </defs>
      <path d="M14 38L25 10Q37 29 50 23Q63 29 75 10L86 38Z" fill="#bc5412" stroke="#f3a62c" strokeWidth="2"/>
      <path d="M6 15C23 29 34 38 50 5C66 38 77 29 94 15L84 49Q50 58 16 49Z"
        fill={fill} stroke="#ad540f" strokeWidth="2.2"/>
      <path d="M9 19C24 32 36 36 50 8C64 36 76 32 91 19" stroke="#fff39f" strokeWidth="3" fill="none"/>
      <path d="M14 42Q50 50 86 42L84 52Q50 61 16 52Z" fill={`url(#${key}band)`} stroke="#a65411" strokeWidth="1.8"/>
      <path d="M16 44Q50 52 84 44" fill="none" stroke="#fff7bc" strokeWidth="2.5"/>
      <Pair>
        <circle cx="6" cy="15" r="4.25" fill={fill} stroke="#ffdf60"/>
        <circle cx="25" cy="11" r="2.6" fill="#ffda63"/>
        <path d="M19 31L24 40L21 40Z" fill="#ffec77"/>
        <path d="M32 32L36 37L32 42L28 37Z" fill="#fff6bd"/>
      </Pair>
      <path d="M50 22Q68 42 50 45Q32 42 50 22Z" fill={`url(#${key}stone)`} stroke="#fff1a2" strokeWidth="2.2"/>
      <path d="M49 29L46 35" stroke="white" strokeWidth="2.3"/>
      <circle cx="50" cy="5" r="4.7" fill={fill} stroke="#ffe36b"/>
      <Twinkle x={17} y={25} r={5}/>
    </>}
  </svg>;
}
