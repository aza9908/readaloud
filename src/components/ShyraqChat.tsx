/**
 * One way into a conversation with Shyraq outside a book (home, the shelf).
 *
 * Where the browser can record and the speech service is on, the tap opens the hands-free talk
 * (ShyraqTalk) with the microphone created inside that very tap (VoiceCapture.begin(), needed on
 * iPhone). Anywhere else the same tap opens the text chat (ShyraqDialog), so the entry is never
 * hidden: a child without a microphone can still type a question and hear the answer.
 */
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import type { useGuideVoice } from "@/hooks/useGuideVoice";
import { phraseRecordingAvailable } from "@/hooks/useRecordedPhrase";
import { SPEECH_SERVICE_ENABLED } from "@/lib/speechService";
import { talkLines } from "@/lib/talkSession";
import type { Language } from "@/lib/types";
import { VoiceCapture } from "@/lib/voiceCapture";
import { ShyraqDialog } from "./ShyraqDialog";
import { ShyraqTalk } from "./ShyraqTalk";

const askHello: Record<Language, string> = {
  ru: "Спроси меня о чём хочешь. Можно написать вопрос.",
  kk: "Қалағаныңды сұра. Сұрағыңды жазып жіберуге болады.",
  en: "Ask me anything you like. You can type your question.",
};

/** Hands-free talk needs recording in this browser, the speech service and a signed-in family (guests count). */
export function canTalkHere(signedIn: boolean) {
  return SPEECH_SERVICE_ENABLED && signedIn && phraseRecordingAvailable();
}

export function useShyraqChat({ language, profileId, voice, title, readingLight }: {
  language: Language; profileId: string; voice: ReturnType<typeof useGuideVoice>; title?: string; readingLight?: number;
}) {
  const { user } = useAuth();
  const [chat, setChat] = useState<{ capture: VoiceCapture | null } | "text" | null>(null);
  const talk = canTalkHere(!!user);
  const open = () => {
    const capture = talk ? VoiceCapture.begin() : null;
    voice.stop();
    voice.activate();
    setChat(talk ? { capture } : "text");
  };
  const close = () => { voice.stop(); setChat(null); };
  const sheet = chat === null ? null
    : chat === "text"
      ? <ShyraqDialog readingLight={readingLight} language={language} profileId="" word="" hello={askHello[language]} title={title}
          playing={voice.playing} subscribeVoiceLevel={voice.subscribeVoiceLevel} play={voice.speak} close={close} />
      : <ShyraqTalk readingLight={readingLight} language={language} capture={chat.capture} profileId={profileId} context={title ? { title } : undefined}
          voice={{ activate: voice.activate, speak: voice.speak, prepare: voice.prepare, stop: voice.stop, subscribeVoiceLevel: voice.subscribeVoiceLevel }}
          close={close} />;
  return { open, label: talkLines[language].title, sheet, active: chat !== null, handsFree: talk };
}
