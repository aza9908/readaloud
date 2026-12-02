import { useState, type PointerEvent, type ReactNode } from "react";
import { Check, Compass, Pause, Volume2 } from "lucide-react";
import type { SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { SceneClue } from "@/lib/sceneActivities";
import type { Language } from "@/lib/types";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ShyraqAvatar } from "./ShyraqAvatar";

export const exploreLabels = {
  ru: { open: "Внутри сказки", close: "Закрыть", task: "Найди ответ на картинке", solved: "Задание выполнено", question: "Послушать вопрос", hear: "Послушать деталь", stop: "Остановить озвучку",
    found: "Ты заметил самое важное!", tryAgain: "Присмотрись ещё раз.", unavailable: "Озвучка пока недоступна." },
  kk: { open: "Ертегі әлемі", close: "Жабу", task: "Жауабын суреттен тап", solved: "Тапсырма орындалды", question: "Сұрақты тыңдау", hear: "Көріністі тыңдау", stop: "Дыбысты тоқтату",
    found: "Жарайсың, дұрыс таптың!", tryAgain: "Суретке тағы бір қарап көр.", unavailable: "Дыбыс әзірге қолжетімсіз." },
  en: { open: "Inside the story", close: "Close", task: "Find the answer in the picture", solved: "Challenge complete", question: "Hear the question", hear: "Hear the detail", stop: "Stop audio",
    found: "You spotted it!", tryAgain: "Take another look.", unavailable: "Audio is temporarily unavailable." },
};

export type SceneVoice = (language: Language, text: string, discovery?: boolean) => Promise<VoiceOutcome>;

export function SceneExplorer({ id, clue, solved, onFound, language, description, children, close, playing, subscribeVoiceLevel, stop, narrate }: {
  id: string;
  clue: SceneClue;
  solved: boolean;
  onFound: () => void;
  language: Language;
  description: string;
  children: ReactNode;
  close: () => void;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  stop: () => void;
  narrate?: SceneVoice;
}) {
  const [picked, setPicked] = useState<string | null>(solved ? clue[1] : null);
  const [audioError, setAudioError] = useState(false);
  const copy = exploreLabels[language];
  const found = picked === clue[1];
  const choices = [clue[2], clue[3]];
  choices.splice(id.charCodeAt(id.length - 1) % 3, 0, clue[1]);

  function pan(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    const frame = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--scene-x", ((event.clientX - frame.left) / frame.width - .5) * -6 + "px");
    event.currentTarget.style.setProperty("--scene-y", ((event.clientY - frame.top) / frame.height - .5) * -5 + "px");
  }

  async function speak(text: string, discovery = false) {
    setAudioError(false);
    if (await narrate?.(language, text, discovery) === "unavailable") setAudioError(true);
  }

  function select(choice: string) {
    if (found) return;
    setPicked(choice);
    if (choice === clue[1]) {
      onFound();
      void speak(description, true);
    }
  }

  return <RoomSheet title={copy.open} onClose={close} className="story-explorer scene-sheet" returnFocus=".scene-explore-trigger">
    <div lang={language} className="story-explorer-room" data-found={found}>
      <header className="sheet-heading">
        <h2><Compass size={21} aria-hidden="true" />{copy.open}</h2>
        <CloseButton onClick={close} label={copy.close} />
      </header>
      <div className="scene-spread">
        <div className="scene-viewer" onPointerMove={pan} onPointerLeave={event => {
          event.currentTarget.style.removeProperty("--scene-x");
          event.currentTarget.style.removeProperty("--scene-y");
        }}>
          <div className="scene-viewer-art">{children}</div>
          <span className="scene-viewer-glow" aria-hidden="true" />
        </div>
        <section className="scene-conversation" aria-labelledby="scene-question" data-speaking={playing}>
          <div className="scene-companion">
            <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={playing}
              mood={found ? "celebrate" : picked ? "encourage" : "think"} />
            <div className="scene-companion-copy">
              <h3 id="scene-question">{clue[0]}</h3>
              <p role="status">{found ? copy.found + " " + description : picked ? copy.tryAgain : null}</p>
            </div>
          </div>
          <div className="scene-answers" role="group" aria-label={clue[0]}>
            {choices.map(choice => <button type="button" key={choice} aria-pressed={picked === choice}
              aria-disabled={found || undefined} data-answer={picked === choice ? found ? "found" : "retry" : undefined}
              onClick={() => select(choice)}>
              {found && picked === choice && <Check size={17} aria-hidden="true" />}{choice}
            </button>)}
          </div>
          {narrate && <button type="button" className="scene-audio-button" onClick={() => playing ? stop() : void speak(found ? description : clue[0])}>
            {playing ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            {playing ? copy.stop : found ? copy.hear : copy.question}
          </button>}
          {audioError && <p className="scene-audio-error" role="status">{copy.unavailable}</p>}
        </section>
      </div>
    </div>
  </RoomSheet>;
}
