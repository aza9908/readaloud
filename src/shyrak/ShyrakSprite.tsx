/**
 * The classic flame animates. The other skins use the same transparent
 * high-resolution portrait and costume coordinates as the wardrobe.
 */
import type { ShyraqMood } from "@/lib/shyraqMotion";
import { Bookser } from "./Bookser";
import { FlamePortrait } from "./FlamePortrait";
import type { Outfit } from "./flameGifts";
import "./bookser.css";

export function ShyrakSprite({ skin = "classic", charm, mood = "hello", still = false, size, className }: {
  skin?: string; charm?: Outfit["charm"]; mood?: ShyraqMood; fps?: number; still?: boolean; size?: number; className?: string;
}) {
  if (skin !== "classic") return <span className={"bookser bookser-skin " + (className ?? "")} data-mood={mood} aria-hidden="true">
    <FlamePortrait skin={skin} charm={charm}/>
  </span>;
  return <Bookser mood={mood} still={still} size={size} className={className} />;
}
