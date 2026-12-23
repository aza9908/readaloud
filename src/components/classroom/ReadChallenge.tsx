import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Mic, Pause } from "lucide-react";
import { KaraokeText } from "@/components/KaraokeText";
import { useSpeechReader } from "@/hooks/useSpeechReader";
import { engineText, READER_COPY } from "@/lib/readerCopy";
import { respectManualScroll } from "@/lib/readerViewport";
import { SPEECH_SERVICE_ENABLED } from "@/lib/speechService";
import { SPEECH_LANG_TAGS } from "@/lib/types";
import type { Match } from "@/lib/classroom";
import type { Labels } from "./copy";
import { VerifiedPassage } from "./model";
import "@/arena/round.css";

export default function ReadChallenge({ match, busy, c, finish }: {
  match:Match; busy:boolean; c:Labels; finish:()=>void;
}) {
  const words = useMemo(() => match.text.trim().split(/\s+/u), [match.text]);
  const evidence = useMemo(() => new VerifiedPassage(words), [words]);
  const [retry, setRetry] = useState(false);
  const [finished, setFinished] = useState(false);
  const sent = useRef(false);
  const labels = READER_COPY[match.language];
  const reader = useSpeechReader({
    words, markPage:"classroom/" + match.id, lang:SPEECH_LANG_TAGS[match.language],
    serverEnabled:SPEECH_SERVICE_ENABLED, liveHints:false,
    onWordsVerified: indices => evidence.accept(indices),
    onPageComplete: () => {
      reader.pause();
      const missing = evidence.missing;
      if (missing !== undefined) {
        reader.seek(missing, evidence.verified);
        setRetry(true);
      } else if (evidence.total && !sent.current) {
        sent.current = true;
        setFinished(true);
        finish();
      }
    },
  });
  const { pause, isListening, isStarting, subscribeCursor } = reader;
  useEffect(respectManualScroll, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pause);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pause);
    };
  }, [pause]);
  useEffect(() => {
    if (!isListening) return;
    let timer:number;
    const stop = subscribeCursor(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(pause, 45000);
    });
    return () => { stop(); window.clearTimeout(timer); };
  }, [isListening, subscribeCursor, pause]);
  if (finished) return <button className="cr-primary" disabled={busy} onClick={finish}>{busy ? c.wait : c.next}</button>;
  const hint = engineText(match.language, reader.speechError || reader.listeningHint);
  return <section className="ar-round" lang={match.language}>
    <div className="ar-round-step"><BookOpen aria-hidden />{match.title}
      <span>{reader.wordsRead} / {evidence.total}</span></div>
    <div className="ar-round-page">
      <div className="reading-canvas">
        <KaraokeText words={words} fontSizePx={22} registerWordEl={reader.registerWordEl}
          language={match.language} guideLanguage={match.language} spokenIndex={null}/>
      </div>
    </div>
    <p className="ar-round-hint" role="status">{!reader.isSupported ? labels.unsupported : hint ||
      (retry ? c.repeat : isStarting ? labels.mic : isListening ? labels.listening : c.mic)}</p>
    {reader.isSupported && <div className="ar-round-actions">
      {isStarting || isListening ? <button className="ar-round-main" onClick={pause}><Pause/>{isStarting ? labels.cancel : labels.pause}</button>
        : <button className="ar-round-main" onClick={() => { setRetry(false); void reader.start(); }}>
          <Mic/>{reader.elapsedMs ? labels.continue : labels.read}
        </button>}
    </div>}
  </section>;
}
