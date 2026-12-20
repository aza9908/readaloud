import { useState } from "react";
import { SHYRAK_ASSETS } from "./assets";
import type { Outfit } from "./flameGifts";
import "./flamePortrait.css";

// The small shop thumbnails bake hats and the background into 300px squares.
// Use the transparent full-size face everywhere a child tries on a costume.
export function FlamePortrait({ skin, charm }: { skin: string; charm?: Outfit["charm"] }) {
  const [failed, setFailed] = useState(false);
  const headpiece = charm && !["scarf","bow","wings","dragon","cosmos"].includes(charm);
  const baseCrown = skin === "gold" && !headpiece;
  const fallback = skin === "gold" && headpiece ? "classic" : skin;
  return <span className="flame-portrait" data-skin={skin} aria-hidden="true">
    <img className={failed ? "fp-fallback" : "fp-full"} alt="" draggable={false} width={failed ? 300 : 1018} height={failed ? 300 : 1280}
      src={failed ? SHYRAK_ASSETS.skinImage(fallback) : "/shyrak/bookser/rig/still.webp"}
      onError={failed ? undefined : () => setFailed(true)} />
    {!failed && <svg viewBox="0 0 100 100" className="fp-detail" fill="none">
      {baseCrown && <g transform="translate(47 10) rotate(12)" strokeLinejoin="round">
        <path fill="#ffcd46" stroke="#af591c" strokeWidth=".65" d="M-8 5L-11-5L-5 0L0-7L5 0L11-5L8 5Q0 3-8 5Z"/>
        <path d="M-8 5Q0 3 8 5" stroke="#fff1a6" strokeWidth="1.3"/>
        <path fill="#ffef94" d="M-10-4L-6 0L-7 4ZM0-6L-3 0L0 3Z"/>
        {[-11,0,11].map(x=><circle key={x} cx={x} cy={x?-5:-7} r="1.2" fill="#ffe890"/>)}
      </g>}
      {skin === "moon" && <path d="M24 24a5 5 0 1 1-4-9q-3 8 4 9M83 39a4 4 0 1 1-3-7q-2 6 3 7" fill="#d5ecff"/>}
      {skin === "emerald" && <path d="M24 34Q15 32 16 25Q24 26 24 34M77 28Q76 20 84 20Q83 26 77 28" fill="#6ff4bb"/>}
      {(skin === "amethyst" || skin === "gold") && [0,1,2].map(i=>
        <path key={i} fill={skin === "gold" ? "#ffe077":"#f1bcff"} transform={["translate(22 30)","translate(77 20)","translate(83 38) scale(.7)"][i]} d="M0-4Q.4-.4 3 0Q.4.4 0 4Q-.4.4-3 0Q-.4-.4 0-4" />)}
    </svg>}
  </span>;
}
