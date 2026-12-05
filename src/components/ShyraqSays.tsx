import type { ReactNode } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";

// Without a voice Shyraq is silent here: he only greets the reader from the top of a screen.
const quiet: SubscribeVoiceLevel = () => () => {};

/** Shyraq with a speech bubble: the heading of a screen, said by the guide. */
export function ShyraqSays({ id, title, mood = "hello", voice, children }: {
  id: string; title: ReactNode; mood?: ShyraqMood;
  /** When he speaks up on this screen (an idle line), his mouth follows the voice. */
  voice?: { subscribeVoiceLevel: SubscribeVoiceLevel; playing: boolean };
  children?: ReactNode;
}) {
  return <section className="shyraq-says" aria-labelledby={id} data-speaking={voice?.playing ? "true" : undefined}>
    <span className="shyraq-says-art" aria-hidden="true">
      <ShyraqAvatar subscribeVoiceLevel={voice?.subscribeVoiceLevel ?? quiet} playing={voice?.playing ?? false} mood={mood} />
    </span>
    <div className="shyraq-says-bubble">
      <h1 id={id}>{title}</h1>
      {children}
    </div>
  </section>;
}
