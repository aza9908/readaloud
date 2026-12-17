/**
 * Bookser in the campfire shell, as the owner's recordings show him: the classic flame is the real
 * animated cut-out (Bookser.tsx); the other flames are their real Market pictures (public/shyrak/skin-*.webp).
 * Nothing here is drawn.
 */
import type { ShyraqMood } from "@/lib/shyraqMotion";
import { Bookser } from "./Bookser";
import { SHYRAK_ASSETS } from "./assets";
import "./bookser.css";

export function ShyrakSprite({ skin = "classic", mood = "hello", still = false, size, className }: {
  skin?: string; mood?: ShyraqMood; fps?: number; still?: boolean; size?: number; className?: string;
}) {
  if (skin !== "classic") return <span className={"bookser bookser-skin " + (className ?? "")} data-mood={mood} aria-hidden="true">
    <img src={SHYRAK_ASSETS.skinImage(skin)} width={300} height={300} alt="" decoding="async" draggable={false} />
  </span>;
  return <Bookser mood={mood} still={still} size={size} className={className} />;
}
