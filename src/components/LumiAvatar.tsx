import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import owl from "@/assets/companions/lumi-owl.webp";
import expression from "@/assets/companions/lumi-owl-expression.webp";

export function LumiAvatar({ subscribeVoiceLevel, playing, className = "" }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  className?: string;
}) {
  const puppet = useRef<HTMLSpanElement>(null);
  useEffect(() => subscribeVoiceLevel(level => {
    const element = puppet.current;
    if (element) element.style.setProperty("--lumi-open", level.toFixed(2));
  }), [subscribeVoiceLevel]);

  return <span className={`lumi-avatar ${className}`} aria-hidden="true" data-speaking={playing}>
    <span className="lumi-rig" ref={puppet}>
      <span className="lumi-pose">
        <img className="lumi-base" src={owl} width="768" height="768" alt="" draggable="false" />
        <img className="lumi-expression lumi-blink-left" src={expression} width="768" height="768" alt="" draggable="false" />
        <img className="lumi-expression lumi-blink-right" src={expression} width="768" height="768" alt="" draggable="false" />
        <img className="lumi-expression lumi-beak" src={expression} width="768" height="768" alt="" draggable="false" />
      </span>
    </span>
  </span>;
}
