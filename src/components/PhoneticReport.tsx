/**
 * PhoneticReport — «Фонетический разбор» в родительском дашборде.
 *
 * Показывает, в каких буквах и сочетаниях ребёнок запинается, и что потренировать.
 * Считается только из того, что приложение действительно знает: из слов, на которых
 * ребёнок запнулся при чтении (session.struggledWords), в сравнении со словами книг,
 * которые он читал. Замера отдельных звуков пока нет, и карточка говорит об этом прямо.
 * Если данных мало, так и пишем: ничего не выдумываем.
 *
 * Логика в lib/readingReport.ts (phoneticBreakdown) и lib/phonetics.ts, тексты в
 * lib/phoneticCopy.ts. Здесь только загрузка прочитанных книг, озвучка и разметка.
 */
import "./PhoneticReport.css";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Info, Lightbulb, Volume2 } from "lucide-react";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { getBook } from "@/lib/firestore";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { LIBRARY_COPY } from "@/lib/childCopy";
import { PATTERNS_BY_LANGUAGE, PHONETIC_REPORT, summaryLine } from "@/lib/phoneticCopy";
import type { PatternTag } from "@/lib/phonetics";
import {
  hardWordsOf, phoneticBreakdown, readerBaseline, PHONETIC_EVIDENCE,
  type AnalysedHardWord, type PatternFinding,
} from "@/lib/readingReport";
import { SPEECH_SERVICE_ENABLED } from "@/lib/speechService";
import { LANGUAGES, type Book, type ChildProfile, type Language, type ReadingSession } from "@/lib/types";

/** Сколько последних книг одного языка открываем для сравнения. */
const MAX_BOOKS = 12;
const DAY_MS = 86400000;

type Shelf = ReadonlyMap<string, Book | null>;

/** Книги по их id. Каждая запрашивается один раз; недоступная книга просто не участвует в сравнении. */
function useBooks(ids: string[]): Shelf | null {
  const key = ids.join("\n");
  const requests = useRef(new Map<string, Promise<Book | null>>());
  const [loaded, setLoaded] = useState<{ key: string; shelf: Shelf } | null>(null);
  useEffect(() => {
    if (!ids.length) return;
    let active = true;
    const all = ids.map(id => {
      let request = requests.current.get(id);
      if (!request) requests.current.set(id, request = getBook(id).catch(() => null));
      return request;
    });
    void Promise.all(all).then(books => { if (active) setLoaded({ key, shelf: new Map(ids.map((id, i) => [id, books[i]])) }); });
    return () => { active = false; };
    // `key` stands for the list of ids.
  }, [key]);
  return loaded?.key === key ? loaded.shelf : null;
}

/** A dot between syllables, except right after the word's own hyphen. */
const separatorBefore = (parts: readonly string[], index: number) => index > 0 && !/[-‐‑]$/u.test(parts[index - 1]);

/** The word's own hyphen keeps its CSS margins (`.word-hyphen`). */
function wordHyphens(text: string): ReactNode {
  if (!/[-‐‑]/u.test(text)) return text;
  return text.split(/([-‐‑])/u).map((part, i) => i % 2 ? <span key={i} className="word-hyphen">{part}</span> : part);
}

/** Слово по слогам в отчёте для родителя; буквы, в которых сидит трудность, выделены. */
function Syllables({ entry, tag }: { entry: AnalysedHardWord; tag?: PatternTag }) {
  const { syllables, spans } = entry.phonetics;
  const marked = (index: number) => !!tag && spans.some(span => span.tag === tag && index >= span.start && index < span.end);
  let offset = 0;
  return <span className="phonetic-syllables" lang={entry.language} aria-hidden="true">
    {syllables.map((part, at) => {
      const start = offset;
      offset += part.length;
      // Подряд идущие выделенные буквы собираем в один <mark>.
      const runs: { text: string; on: boolean }[] = [];
      [...part].forEach((letter, i) => {
        const on = !/[-‐‑]/u.test(letter) && marked(start + i);
        const last = runs[runs.length - 1];
        if (last && last.on === on) last.text += letter; else runs.push({ text: letter, on });
      });
      return <span key={at}>
        {separatorBefore(syllables, at) && <span className="phonetic-dot">·</span>}
        {runs.map((run, i) => run.on ? <mark key={i}>{run.text}</mark> : wordHyphens(run.text))}
      </span>;
    })}
  </span>;
}

function HardWord({ entry, tag, playing, listen, showCount }: {
  entry: AnalysedHardWord; tag?: PatternTag; playing: boolean; listen?: (word: string) => void; showCount?: boolean;
}) {
  const { language: ui } = useGuidePreferences();
  const text = PHONETIC_REPORT[ui];
  const often = showCount && entry.count > 1 ? text.often(entry.count) : "";
  const body = <>
    <Syllables entry={entry} tag={tag} />
    {often && <span className="phonetic-times" aria-hidden="true">{entry.count}×</span>}
  </>;
  if (!listen) {
    return <span className="phonetic-word" lang={ui}>
      <span className="sr-only"><bdi lang={entry.language}>{entry.word}</bdi>{often}</span>{body}
    </span>;
  }
  return <button type="button" className="phonetic-word" lang={ui} data-playing={playing}
    aria-label={text.listen(entry.word) + often} onClick={() => listen(entry.word)}>
    <Volume2 size={18} aria-hidden="true" />{body}
  </button>;
}

function Pattern({ finding, spoken, listen }: { finding: PatternFinding; spoken: string | null; listen?: (word: string) => void }) {
  const { language: ui } = useGuidePreferences();
  const text = PHONETIC_REPORT[ui];
  const copy = PATTERNS_BY_LANGUAGE[ui][finding.tag];
  const { words, of, lift } = finding.text;
  return <li className="phonetic-pattern">
    <h3>{copy.name}</h3>
    <p className="phonetic-evidence">
      {text.evidence(words, of, lift, finding.tag.endsWith("-long"))}
    </p>
    <ul className="phonetic-words" aria-label={text.examples}>
      {finding.examples.map(entry => <li key={entry.word}>
        <HardWord entry={entry} tag={finding.tag} playing={spoken === entry.word} listen={listen} />
      </li>)}
    </ul>
    <p className="phonetic-tip">
      <Lightbulb size={18} aria-hidden="true" />
      <span><strong>{text.tip} </strong>{copy.tip}</span>
    </p>
  </li>;
}

export function PhoneticReport({ profile, sessions }: { profile: ChildProfile; sessions: ReadingSession[] }) {
  const { language: ui } = useGuidePreferences();
  const text = PHONETIC_REPORT[ui];
  const heading = useId();
  const [now] = useState(() => Date.now());
  const since = now - PHONETIC_EVIDENCE.windowDays * DAY_MS;
  const words = useMemo(() => hardWordsOf(sessions, profile.hardWords), [sessions, profile.hardWords]);

  // Языки, на которых есть трудные слова; первым идёт тот, где их больше.
  const languages = useMemo(() => {
    const count = (language: Language) => words.filter(word => word.language === language && word.lastAt >= since).length;
    return LANGUAGES.map(({ value }) => ({ value, words: count(value) }))
      .filter(language => language.words > 0).sort((a, b) => b.words - a.words);
  }, [words, since]);
  const [choice, setChoice] = useState<Language | null>(null);
  const language = languages.find(item => item.value === choice)?.value ?? languages[0]?.value;
  const enough = (languages.find(item => item.value === language)?.words ?? 0) >= PHONETIC_EVIDENCE.minHardWords;

  // Книги для сравнения нужны, только когда слов уже хватает для выводов.
  const bookIds = useMemo(() => !language || !enough ? [] : [...new Set(sessions
    .filter(session => session.language === language && (session.updatedAt || 0) >= since)
    .map(session => session.bookId))].slice(0, MAX_BOOKS), [sessions, language, enough, since]);
  const shelf = useBooks(bookIds);
  const comparing = enough && bookIds.length > 0 && !shelf;
  const breakdown = useMemo(() => language
    ? phoneticBreakdown(words, shelf ? readerBaseline(sessions, shelf, language, now) : null, language, now) : null,
  [words, sessions, shelf, language, now]);

  // Слово медленно голосом Шырақа, как в списке трудных слов на экране чтения.
  const voice = useGuideVoice();
  const [spoken, setSpoken] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);
  const turn = useRef(0);
  const listen = !SPEECH_SERVICE_ENABLED || !language ? undefined : async (word: string) => {
    const mine = ++turn.current;
    voice.activate();
    setSilent(false);
    setSpoken(word);
    const outcome = await voice.speak([{ language, text: word, slow: true }]);
    if (turn.current !== mine) return;
    setSpoken(null);
    setSilent(outcome === "unavailable");
  };

  const status = comparing ? "comparing" : breakdown?.status ?? "empty";
  return (
    <section lang={ui} className="card phonetic-report" aria-labelledby={heading}>
      <div className="report-section-heading">
        <h2 id={heading}>{text.title}</h2>
        {languages.length > 1 && <div className="report-period" role="group" aria-label={text.languages}>
          {languages.map(({ value }) => (
            <button key={value} type="button" aria-pressed={language === value}
              onClick={() => { turn.current++; voice.stop(); setSpoken(null); setSilent(false); setChoice(value); }}>{LIBRARY_COPY[ui].languages[value]}</button>
          ))}
        </div>}
      </div>

      {status === "empty" && <p className="phonetic-summary">{text.empty(profile.name)}</p>}
      {status === "comparing" && <p className="phonetic-summary" role="status">{text.comparing}</p>}
      {status === "collecting" && breakdown && <p className="phonetic-summary">
        {text.collecting(breakdown.hardWords, PHONETIC_EVIDENCE.minHardWords)}
      </p>}
      {status === "no-baseline" && <p className="phonetic-summary">{text.unavailable}</p>}
      {status === "no-pattern" && <p className="phonetic-summary">{text.noPattern}</p>}
      {status === "patterns" && breakdown && <>
        <p className="phonetic-summary">{summaryLine(breakdown.findings.map(finding => finding.tag), ui)}</p>
        <p className="phonetic-count">{text.count(breakdown.hardWords, PHONETIC_EVIDENCE.windowDays)}</p>
        <ul className="phonetic-patterns">
          {breakdown.findings.map(finding => <Pattern key={finding.tag} finding={finding} spoken={spoken} listen={listen} />)}
        </ul>
      </>}

      {silent && <p className="phonetic-count" role="status">{text.silent}</p>}

      {breakdown && breakdown.recent.length > 0 && <div className="phonetic-recent">
        <h3>{text.recent}</h3>
        <ul className="phonetic-words">
          {breakdown.recent.map(entry => <li key={entry.word}>
            <HardWord entry={entry} playing={spoken === entry.word} listen={listen} showCount />
          </li>)}
        </ul>
      </div>}

      <p className="report-footnote phonetic-note">
        <Info size={16} aria-hidden="true" />
        <span>{text.note}</span>
      </p>
    </section>
  );
}
