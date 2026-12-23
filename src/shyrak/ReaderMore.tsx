import { useEffect, useRef, type ReactNode } from "react";
import { BookOpen, ChevronDown, MessageCircle, Minus, Moon, Plus, Sun, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import type { Language } from "@/lib/types";
import type { ReaderCopy } from "@/lib/readerCopy";
import { SHYRAK_COPY } from "./copy";

const labels = {
  ru: { read: "Текст", chat: "Чат", voice: "Голос", day: "День", night: "Ночь", progress: "Успехи и маркет" },
  kk: { read: "Мәтін", chat: "Чат", voice: "Дауыс", day: "Күн", night: "Түн", progress: "Жетістіктер мен дүкен" },
  en: { read: "Text", chat: "Chat", voice: "Voice", day: "Day", night: "Night", progress: "Progress & market" },
};

interface Props {
  market: boolean;
  open: boolean; close: () => void; language: Language; ui: ReaderCopy;
  title: string; bookLanguage: Language; fontSize: number; adjustType: (delta: number) => void;
  pageNav: ReactNode; tools?: ReactNode; dark: boolean; toggleTheme: () => void; children: ReactNode;
  read: () => void; talk?: () => void; spoken: boolean; toggleVoice: () => void; showSource?: () => void;
}

/** The reading controls stay in the same place as the passage resizes. */
export function ReaderMore(p: Props) {
  const c = SHYRAK_COPY[p.language], short = labels[p.language];
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = menu.current;
    if (!node || !p.open) return;
    node.scrollTop = 0;
    node.querySelector<HTMLButtonElement>(".sh-more-close")?.focus({ preventScroll: true });
  }, [p.open]);
  return <div className="sh-more-menu" id="sh-more-menu" role="group" lang={p.language}
    ref={menu} aria-label={p.ui.controls} hidden={!p.open} onClick={event => {
      if ((event.target as Element).closest(".reader-listen-page:enabled")) p.close();
    }}>
    <div className="sh-more-heading">
      <BookOpen size={22} aria-hidden="true" />
      <strong lang={p.bookLanguage} title={p.title}>{p.title}</strong>
      <button type="button" className="sh-more-close" aria-label={p.ui.close} onClick={p.close}><X size={21} aria-hidden="true" /></button>
    </div>
    <div className="type-controls sh-type" role="group" aria-label={p.ui.typeSize}>
      <button type="button" disabled={p.fontSize <= TYPE_MIN} onClick={() => p.adjustType(-2)}
        aria-label={p.ui.smallerTitle} title={p.ui.smallerTitle} aria-controls="reader-passage">
        <span aria-hidden="true">A</span><Minus size={18} strokeWidth={3} aria-hidden="true" />
      </button>
      <div className="sh-type-preview">
        <span>{p.ui.typeSize}</span>
        <output aria-label={p.ui.fontSize} aria-live="polite" aria-atomic="true">
          <span aria-hidden="true" style={{fontSize: p.fontSize}}>Aa</span>
          {p.fontSize}<span className="sr-only"> {p.ui.pixels}</span>
        </output>
      </div>
      <button type="button" disabled={p.fontSize >= TYPE_MAX} onClick={() => p.adjustType(2)}
        aria-label={p.ui.largerTitle} title={p.ui.largerTitle} aria-controls="reader-passage">
        <span aria-hidden="true">A</span><Plus size={18} strokeWidth={3} aria-hidden="true" />
      </button>
    </div>
    {p.pageNav}
    {p.tools}
    <div className="sh-more-modes">
      <button type="button" data-icon="book" aria-label={c.readMode} title={c.readMode} onClick={p.read}>
        <BookOpen aria-hidden="true" />{short.read}
      </button>
      {p.talk && <button type="button" data-icon="talk" aria-label={c.talkMode} title={c.talkMode} onClick={p.talk}>
        <MessageCircle aria-hidden="true" />{short.chat}
      </button>}
      <button type="button" data-icon="voice" aria-label={p.spoken ? c.voiceOff : c.voiceOn}
        title={p.spoken ? c.voiceOff : c.voiceOn} aria-pressed={p.spoken} onClick={p.toggleVoice}>
        {p.spoken ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}{short.voice}
      </button>
      <button type="button" data-icon="theme" aria-label={p.dark ? p.ui.theme.light : p.ui.theme.dark}
        title={p.dark ? p.ui.theme.light : p.ui.theme.dark} onClick={p.toggleTheme}>
        {p.dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}{p.dark ? short.day : short.night}
      </button>
    </div>
    <details className="sh-more-progress">
      <summary><Trophy size={19} aria-hidden="true" />
        {p.market ? short.progress : { ru: "Успехи", kk: "Жетістіктер", en: "Progress" }[p.language]}
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {p.children}
    </details>
    {p.showSource && <button type="button" className="reader-credit sh-more-link" aria-haspopup="dialog" onClick={p.showSource}>{p.ui.source}</button>}
  </div>;
}
