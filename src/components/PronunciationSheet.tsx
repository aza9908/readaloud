import { useEffect, useState } from "react";
import { Ear, Mic } from "lucide-react";
import { savePronunciationAttempt } from "@/lib/firestore";
import { checkPronunciation, type PronunciationResult } from "@/lib/speechService";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { CloseButton, RoomSheet } from "./RoomControls";

export function PronunciationSheet({word,language,uid,profileId,sessionId,onClose,onMatch}: {
  word: string; language: Language; uid: string; profileId: string; sessionId: string;
  onClose: () => void; onMatch: (ms: number) => void;
}) {
  const [answer,setAnswer] = useState<PronunciationResult | null>(null);
  const [duration,setDuration] = useState(0);
  const [notice,setNotice] = useState("");
  const [voice,setVoice] = useState<SpeechSynthesisVoice>();
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const choose = () => setVoice(synth.getVoices().find(v => v.localService && v.lang.split("-")[0] === language));
    choose(); synth.addEventListener("voiceschanged",choose);
    return () => { synth.removeEventListener("voiceschanged",choose); synth.cancel(); };
  },[language]);
  const capture = useRecordedPhrase(true, profileId, sessionId + "/" + word, 4, async (segment, signal) => {
    const target = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const result = await checkPronunciation(target, language, segment, signal);
    if (!signal.aborted) await savePronunciationAttempt(uid, profileId, sessionId, target, result.status);
    return result;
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
