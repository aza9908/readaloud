import { useGuidePreferences } from "./GuidePreferences";
import type { MouseEvent, ReactNode } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";

// Without a voice Shyraq is silent here: he only greets the reader from the top of a screen.
const quiet: SubscribeVoiceLevel = () => () => {};

/**
 * Shyraq with a speech bubble: the heading of a screen, said by the guide.
 * `talk`: tapping Shyraq or his bubble starts a conversation with him (the microphone has to be
 * created inside that tap, so `talk.open` runs synchronously in the click). Buttons and links
 * inside the bubble keep their own action. With an `action` button for the same talk, Shyraq is a
 * pointer shortcut only, so screen readers and the keyboard meet one «Поговорить с Шыраком».
 */
export function ShyraqSays({ id, title, mood = "hello", voice, talk, action, children }: {
  id: string; title: ReactNode; mood?: ShyraqMood;
  /** When he speaks up on this screen (an idle line), his mouth follows the voice. */
  voice?: { subscribeVoiceLevel: SubscribeVoiceLevel; playing: boolean };
  talk?: { open: () => void; label: string };
  /** A button under the bubble (on a narrow phone under Shyraq and the bubble together). */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { effects, spoken, language } = useGuidePreferences();
  const avatar = <ShyraqAvatar paintedBody tickleSound={effects && spoken && language} subscribeVoiceLevel={voice?.subscribeVoiceLevel ?? quiet} playing={voice?.playing ?? false} mood={mood} />;
  const tapBubble = talk && ((event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button, a, input, label")) return;
    talk.open();
  });
  return <section className="shyraq-says" aria-labelledby={id} data-speaking={voice?.playing ? "true" : undefined} data-talk={talk ? "true" : undefined}>
    {talk
      ? <button type="button" className="shyraq-says-art shyraq-says-tap" title={talk.label} onClick={talk.open}
          aria-hidden={action ? true : undefined} tabIndex={action ? -1 : undefined} aria-label={action ? undefined : talk.label}>{avatar}</button>
      : <span className="shyraq-says-art" aria-hidden="true">{avatar}</span>}
    <div className="shyraq-says-bubble" onClick={tapBubble}>
      <h1 id={id}>{title}</h1>
      {children}
    </div>
    {action && <div className="shyraq-says-action">{action}</div>}
  </section>;
}
