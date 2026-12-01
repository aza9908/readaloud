import { useEffect, useState } from "react";
import { getFunctions, httpsCallable } from "firebase/functions";
import { Ear, Mic } from "lucide-react";
import { app } from "@/lib/firebase";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { CloseButton, RoomSheet } from "./RoomControls";

type Result = { status: "matched" | "practice" | "unclear"; focus: string };
const check = httpsCallable<Record<string, unknown>, Result>(getFunctions(app,"europe-west1"),"checkReadingSounds",{timeout:65000});

export function PronunciationSheet({word,language,page,wordIndex,profileId,sessionId,onClose,onMatch}: {
  word: string; language: Language; page: number; wordIndex: number; profileId: string; sessionId: string;
  onClose: () => void; onMatch: (ms: number) => void;
}) {
  const [answer,setAnswer] = useState<Result | null>(null);
  const [duration,setDuration] = useState(0);
  const [notice,setNotice] = useState("");
  const [voice,setVoice] = useState<SpeechSynthesisVoice>();
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const choose = () => setVoice(synth.getVoices().find(v => v.lang.split("-")[0] === language));
    choose(); synth.addEventListener("voiceschanged",choose);
    return () => { synth.removeEventListener("voiceschanged",choose); synth.cancel(); };
  },[language]);
  const capture = useRecordedPhrase(true,profileId,sessionId+"/"+page+"/"+wordIndex,4, async segment => {
    const attemptId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,"0")).join("");
    const today = new Date();
    const day = [today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
    return (await check({expectedWord:word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu,""),day,profileId,sessionId,page,wordIndex,attemptId,audioBase64:segment.base64,mimeType:segment.mimeType})).data;
  }, (value,ms) => { setAnswer(value); setDuration(ms); },setNotice);
  const idle = capture.stage === "idle";
  return <RoomSheet title="Произношение" onClose={onClose} className="small-sheet space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold">Произнеси одно слово</h2>
      <CloseButton onClick={onClose} />
    </div>
    <p className="text-3xl font-bold" lang={language}>{word}</p>
    {voice && <button className="bar-link" disabled={!idle} onClick={() => {
      const sample = new SpeechSynthesisUtterance(word); sample.voice=voice; sample.lang=SPEECH_LANG_TAGS[language]; sample.rate=0.82;
      speechSynthesis.cancel(); speechSynthesis.speak(sample);
    }}><Ear size={16}/>Послушать слово</button>}
    <p role="status">{notice || (answer?.status === "matched" ? "Звуки похожи на образец."
      : answer?.status === "practice" ? (answer.focus ? "Попробуй ещё раз. Обрати внимание на звук /"+answer.focus+"/." : "Попробуй ещё раз произнести слово целиком.")
      : answer?.status === "unclear" ? "Запись не удалось уверенно оценить. Можно повторить." : "Нажми на микрофон и произнеси слово. Запись длится до четырёх секунд.")}</p>
    {answer?.status === "matched" && <button className="world-primary" onClick={() => onMatch(duration)}>Продолжить чтение</button>}
    <button className="world-secondary" disabled={capture.stage === "requesting" || capture.stage === "transcribing"} onClick={() => {
      if (idle) { setAnswer(null); setNotice(""); window.speechSynthesis?.cancel(); }
      void capture.toggle();
    }}><Mic size={17}/>{capture.stage === "recording" ? "Закончить запись" : capture.stage === "transcribing" ? "Слушаем звуки…" : capture.stage === "requesting" ? "Включаем микрофон…" : "Произнести слово"}</button>
  </RoomSheet>;
}
