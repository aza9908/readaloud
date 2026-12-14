import { useGuidePreferences } from "./GuidePreferences";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Bookmark, BookmarkCheck, BookOpen, Check, ChevronLeft, ChevronRight, Moon, Sparkles, Square, Sun, Volume2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { Language } from "@/lib/types";
import books from "@/lib/libraryBooks.json";
import { LANDING } from "@/lib/landingCopy";
import { GUIDE_PANEL_COPY, READER_COPY, WORD_HELP_COPY } from "@/lib/readerCopy";
import { prepareSyllables, syllablePieces } from "@/lib/syllableDisplay";
import { syllableContent } from "./SyllableDisplay";
import { sampleVoice } from "@/lib/sampleVoice";
import { wordAt } from "@/lib/karaokeTiming";
import { ReaderTitle } from "./ReaderTitle";
import { ShyraqAvatar } from "./ShyraqAvatar";

const illustrations = import.meta.glob<string>("/src/assets/library/{kurochka,camel-horns,henny-penny}-*.webp", { eager: true, import: "default" });
const copy = {
  ru: { story: "Сказка", play: "Послушать Bookser", game: "Игра", hear: "Читаем вместе", find: "Какое слово прозвучало?",
    pick: "Выбери слово, чтобы разобрать его по слогам.", empty: "Нажми на закладку рядом со словом, чтобы вернуться к нему здесь.",
    save: "Отложить слово", saved: "Убрать из словарика", hint: "Слушай и следи за подсветкой.", again: "Послушай ещё раз", next: "Ещё слово",
    bookmark: "Страница сохранена", practice: "Для озвучки открой «Звуки».", choices: [1, 5, 9, 18] },
  en: { story: "Story", play: "Listen to Bookser", game: "Game", hear: "Read along", find: "Which word did you hear?",
    pick: "Choose a word to see its syllables.", empty: "Tap the bookmark beside a word to keep it here.",
    save: "Save word", saved: "Remove word", hint: "Listen and follow the highlight.", again: "Listen again", next: "Next word",
    bookmark: "Page saved", practice: "Open Sounds to listen.", choices: [3, 7, 12, 22] },
  kk: { story: "Ертегі", play: "Bookser-ді тыңдау", game: "Ойын", hear: "Бірге оқиық", find: "Қай сөзді естідің?",
    pick: "Буынға бөліп оқу үшін сөзді таңда.", empty: "Сөзді осында сақтау үшін оның жанындағы белгішені бас.",
    save: "Сөзді сақтау", saved: "Сөзді өшіру", hint: "Bookser-ді тыңдап, боялған сөзге қара.", again: "Тағы тыңда", next: "Келесі сөз",
    bookmark: "Бет сақталды", practice: "Тыңдау үшін «Дыбыстар» бөлімін аш.", choices: [0, 4, 8, 15] },
};
type Mode = "story" | "listen" | "game" | "words";
type Entry = { word: string; voiceIndex?: number; page: number };
const idle = () => () => undefined;
const clean = (word: string) => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
const cacheKey = (lang: Language) => "bookser.sample.v1." + lang;

function readSaved(language: Language, count: number) {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey(language)) ?? "null");
    if (data && Number.isInteger(data.page) && data.page >= 0 && data.page < count && Array.isArray(data.words)) {
      return { page: Number(data.page), words: (data.words as Entry[]).filter(w => typeof w?.word === "string" && w.page >= 0 && w.page < count) };
    }
  } catch { /* A private window may not allow storage. */ }
  return { page: 0, words: [] as Entry[] };
}

/** Public, untimed practice. No speech service, child profile, microphone, scoring or coin writes. */
export default function SampleReader({ language, onClose }: { language: Language; onClose: () => void }) {
  const { effects, spoken } = useGuidePreferences();
  const r = READER_COPY[language], c = copy[language], guide = GUIDE_PANEL_COPY[language];
  const story = books.find(b => b.language === language && b.title === LANDING[language].sample.title)!;
  const [voice] = useState(() => sampleVoice(language));
  const [initial] = useState(() => readSaved(language, story.pages.length));
  const [page, setPage] = useState(initial.page);
  const [words, setWords] = useState(initial.words);
  const [mode, setMode] = useState<Mode>("story");
  const [selected, select] = useState<number | null>(null);
  const [font, setFont] = useState(23);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState(0);
  const [round, setRound] = useState(() => Math.floor(Math.random() * c.choices.length));
  const [guess, setGuess] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [split, setSplit] = useState(language !== "en");
  const dialog = useRef<HTMLDialogElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const context = useRef<AudioContext>();
  const buffer = useRef<Promise<AudioBuffer>>();
  const source = useRef<AudioBufferSourceNode>();
  const frame = useRef(0), epoch = useRef(0);
  const gameAnswer = c.choices[round % c.choices.length];
  const pageWords = story.pages[page].split(/\s+/u);
  const shown = mode === "listen" ? voice.words : pageWords;
  const entry = selected === null ? null : { word: clean(shown[selected]), page, voiceIndex: mode === "listen" ? selected : undefined };
  const saved = (word: string) => words.some(e => e.word === word);

  function cancel() {
    ++epoch.current;
    source.current?.stop();
    source.current = undefined;
    cancelAnimationFrame(frame.current);
  }
  function stop() { cancel(); setPlaying(false); }
  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    let alive = true;
    void prepareSyllables(language).then(ready => { if (alive) setSplit(ready); });
    return () => { alive = false; cancel(); sheet.close(); void context.current?.close(); context.current = undefined; };
  }, [language]);
  function store(next: Entry[], position = page) {
    setWords(next);
    try { localStorage.setItem(cacheKey(language), JSON.stringify({ page: position, words: next })); return true; }
    catch { return false; }
  }
  function toggle(w: Entry) {
    store(saved(w.word) ? words.filter(e => e.word !== w.word) : [...words, w]);
  }
  function go(next: Mode, position = page) {
    stop(); setMessage(""); select(null); setMode(next); setPage(position); setGuess(null); setFocus(0);
    if (track.current) track.current.scrollTop = 0;
  }
  async function play(word?: number) {
    stop(); setMessage("");
    const key = epoch.current;
    setPlaying(true);
    try {
      const audio = context.current ??= new AudioContext();
      await audio.resume();
      if (key !== epoch.current) return;
      buffer.current ??= fetch(voice.url).then(response => {
        if (!response.ok) throw new Error();
        return response.arrayBuffer();
      }).then(bytes => audio.decodeAudioData(bytes));
      const sound = await buffer.current;
      if (key !== epoch.current) return;
      const node = source.current = audio.createBufferSource();
      node.buffer = sound; node.connect(audio.destination);
      node.onended = () => {
        if (key !== epoch.current) return;
        cancelAnimationFrame(frame.current);
        setPlaying(false); source.current = undefined;
        if (word === undefined) setFocus(voice.words.length);
      };
      if (word !== undefined) {
        const start = voice.starts[word];
        node.start(0, start, (voice.starts[word + 1] ?? sound.duration) - start);
        return;
      }
      const start = audio.currentTime;
      node.start(start);
      let last = -1;
      function advance() {
        if (key !== epoch.current) return;
        const i = wordAt(voice.starts, audio.currentTime - start);
        if (i >= 0 && i !== last) {
          last = i; setFocus(i);
          const active = track.current?.querySelector<HTMLElement>('[data-word-index="' + i + '"]');
          if (active && track.current) {
            const rect = active.getBoundingClientRect(), view = track.current.getBoundingClientRect();
            if (rect.bottom > view.bottom - 5 || rect.top < view.top) track.current.scrollTop += rect.top - view.top - view.height / 3;
          }
        }
        frame.current = requestAnimationFrame(advance);
      }
      advance();
    } catch {
      if (key === epoch.current) { buffer.current = undefined; stop(); setMessage(r.voiceDown); }
    }
  }
  function begin() {
    if (playing) { stop(); return; }
    go("listen"); void play();
  }
  function tap(i: number) {
    stop(); select(i); setFocus(i);
    if (mode === "listen") void play(i);
  }
  const spell = (word: string) => split
    ? <span className="sample-spelling">{syllableContent(word, syllablePieces(word, language))}</span> : word;
  const src = illustrations["/src/assets/library/" + story.images!.pages[page] + ".webp"];
  const label = mode === "story" ? story.title : mode === "listen" ? c.hear : mode === "game" ? r.warmup : r.wordsTitle;
  const progress = mode === "listen" ? focus / shown.length : page / story.pages.length;
  const won = guess === gameAnswer;
  return <dialog ref={dialog} className="sample-reader" data-night={dark} lang={language} aria-label={story.title}
    onCancel={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="sample-shell">
      <div className="sample-top">
        <button onClick={onClose} aria-label={r.close}><X /></button>
        {mode === "story" ? <details className="sample-source">
          <summary><strong className="reader-title"><ReaderTitle title={label} /></strong><small>{r.pageOf(page + 1, story.pages.length)} · <u>{r.source}</u></small></summary>
          <small>{story.source.author} · {story.source.title}</small>
        </details> : <div><strong>{label}</strong><small>{guide.title}</small></div>}
        <button onClick={() => setDark(!dark)} aria-label={dark ? r.theme.light : r.theme.dark}>{dark ? <Sun /> : <Moon />}</button>
      </div>
      <div className="sample-scroll" ref={track}>
        {(mode === "story" || mode === "listen") && <>
          <div className="sample-scale">
            <button onClick={() => setFont(font - 3)} disabled={font <= 17} aria-label={r.smallerTitle}><ZoomOut aria-hidden="true" /></button>
            <button onClick={() => setFont(font + 3)} disabled={font >= 35} aria-label={r.largerTitle}><ZoomIn aria-hidden="true" /></button>
            {mode === "story" ? <button onClick={() => {
              if (store(words)) setMessage(c.bookmark); else setMessage(r.bookmarkError(r.stop));
            }}>{message === c.bookmark ? <BookmarkCheck /> : <Bookmark />}{message === c.bookmark ? c.bookmark : r.stop}</button> : <button onClick={() => go("story")}><BookOpen />{story.title}</button>}
          </div>
          <div className="sample-meter"><i style={{ width: Math.round(progress * 100) + "%" }} /></div>
          <div className="sample-text">
            <small>{mode === "listen" ? <><Volume2 />{WORD_HELP_COPY[language].tap}</> : c.pick}</small>
            <div style={{ fontSize: font }}>{shown.map((word, i) =>
              <button type="button" key={i} data-word-index={i} data-lit={focus === i} data-read={mode === "listen" && i < focus}
                onClick={() => tap(i)} aria-label={word}>{mode === "story" ? spell(word) : word}</button>)}</div>
          </div>
          {entry && <div className="sample-selection">
            <b>{spell(entry.word)}</b>
            <button onClick={() => toggle(entry)} aria-label={saved(entry.word) ? c.saved : c.save}
              aria-pressed={saved(entry.word)}>{saved(entry.word) ? <BookmarkCheck /> : <Bookmark />}</button>
          </div>}
          {mode === "story" && <div className="sample-navigation">
            <button disabled={page === 0} aria-label={r.prev} onClick={() => go("story", page - 1)}><ChevronLeft /></button>
            <img className="sample-illustration" alt="" src={src} width="960" height="640" />
            <button disabled={page + 1 === story.pages.length} aria-label={r.next} onClick={() => go("story", page + 1)}><ChevronRight /></button>
          </div>}
        </>}
        {mode === "game" && <div className="sample-game">
          <h3>{c.find}</h3>
          {c.choices.map(i => <button key={i} aria-pressed={guess === i} onClick={() => {
            if (!won) { setGuess(i); if (i !== gameAnswer) void play(gameAnswer); }
          }}>{clean(voice.words[i])}{won && gameAnswer === i && <Check />}</button>)}
        </div>}
        {mode === "words" && <div className="sample-words">
          {!words.length && <p>{c.empty}</p>}
          {words.map(w => <div key={w.word}>
            <button onClick={() => {
              if (w.voiceIndex !== undefined) void play(w.voiceIndex);
              else { go("story", w.page); const ix = story.pages[w.page].split(/\s+/u).findIndex(x => clean(x) === w.word); if (ix >= 0) { select(ix); setFocus(ix); } }
            }}>{w.voiceIndex !== undefined ? <Volume2 /> : <BookOpen />}{spell(w.word)}</button>
            <button aria-label={c.saved + " · " + w.word} onClick={() => toggle(w)}><X /></button>
          </div>)}
        </div>}
        <div className="sample-coach">
          <ShyraqAvatar tickleSound={effects && spoken && language} subscribeVoiceLevel={idle} playing={playing} mood={won ? "celebrate" : "encourage"} />
          <div role="status"><b>{guide.title}</b>{message || (mode === "game" ? (won ? r.wellDone + "!" : guess != null ? c.again : c.find) :
            mode === "story" ? (entry ? c.practice : guide.ready) : mode === "words" ? r.practise : c.hint)}</div>
        </div>
      </div>
      <div className="sample-dock">
        {mode === "game" ? <button className="sample-play" onClick={() => {
          if (won) { setRound(round + 1); setGuess(null); void play(c.choices[(round + 1) % c.choices.length]); }
          else void play(gameAnswer);
        }}><AudioLines />{won ? c.next : guide.sounds}</button> :
        <button className="sample-play" onClick={begin}>{playing ? <Square /> : <Volume2 />}{playing ? guide.stop : c.play}</button>}
        <div>{([
          ["story", BookOpen, c.story], ["listen", AudioLines, r.sounds], ["game", Sparkles, c.game], ["words", Bookmark, r.words],
        ] as const).map(([key, Icon, title]) => <button key={key} aria-pressed={mode === key} onClick={() => {
          go(key);
          if (key === "game") void play(gameAnswer);
          if (key === "listen") void play();
        }}><Icon />{title}</button>)}</div>
      </div>
    </div>
  </dialog>;
}
