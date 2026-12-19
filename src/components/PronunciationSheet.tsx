import { PracticeLine } from "./PracticeLine";
import { useEffect, useState } from "react";
import { Ear, Mic } from "lucide-react";
import { savePronunciationAttempt } from "@/lib/firestore";
import { checkPronunciation, type PronunciationResult } from "@/lib/speechService";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { CloseButton, RoomSheet } from "./RoomControls";
import { PRONUNCIATION_COPY, READER_COPY, RECORDING_COPY } from "@/lib/readerCopy";

export function PronunciationSheet({word,language,guideLanguage,uid,profileId,sessionId,onClose,onMatch}: {
  word: string; language: Language; guideLanguage: Language; uid: string; profileId: string; sessionId: string;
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
  }, (value,ms) => { setAnswer(value); setDuration(ms); }, (_message, problem) => setNotice(RECORDING_COPY[guideLanguage][problem]));
  const idle = capture.stage === "idle";
  const c = PRONUNCIATION_COPY[guideLanguage];
  return <RoomSheet title={c.title} onClose={onClose} className="small-sheet space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{c.heading}</h2>
      <CloseButton onClick={onClose} label={READER_COPY[guideLanguage].close} />
    </div>
    <p className="text-3xl font-bold overflow-x-auto" lang={language}><PracticeLine word={word}>{word}</PracticeLine></p>
    {voice && <button className="bar-link" disabled={!idle} onClick={() => {
      const sample = new SpeechSynthesisUtterance(word); sample.voice=voice; sample.lang=SPEECH_LANG_TAGS[language]; sample.rate=0.82;
      speechSynthesis.cancel(); speechSynthesis.speak(sample);
    }}><Ear size={16}/>{c.listen}</button>}
    <p role="status">{notice || (answer?.status === "matched" ? c.matched
      : answer?.status === "practice" ? (answer.focus ? c.focus(answer.focus) : c.again)
      : answer?.status === "unclear" ? c.unclear : c.idle)}</p>
    {answer?.status === "matched" && <button className="world-primary" onClick={() => onMatch(duration)}>{c.continue}</button>}
    <button className="world-secondary" disabled={capture.stage === "requesting" || capture.stage === "transcribing"} onClick={() => {
      if (idle) { setAnswer(null); setNotice(""); window.speechSynthesis?.cancel(); }
      void capture.toggle();
    }}><Mic size={17}/>{capture.stage === "recording" ? c.stop : capture.stage === "transcribing" ? c.checking : capture.stage === "requesting" ? c.mic : c.say}</button>
  </RoomSheet>;
}
