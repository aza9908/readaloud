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
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Info, Lightbulb, Volume2 } from "lucide-react";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { getBook } from "@/lib/firestore";
import { PATTERN_COPY, summaryLine, wordsForm } from "@/lib/phoneticCopy";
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

/** «в 2,3 раза», «в 5 раз». */
function times(lift: number): string {
  if (lift >= 10) return "более чем в 10 раз";
  const rounded = Math.round(lift * 10) / 10;
  if (Number.isInteger(rounded)) return `в ${rounded} ${wordsForm(rounded, "раз", "раза", "раз")}`;
  return `в ${String(rounded).replace(".", ",")} раза`;
}

/** Слово по слогам; буквы, в которых сидит трудность, выделены. */
function Syllables({ entry, tag }: { entry: AnalysedHardWord; tag?: PatternTag }) {
  const { syllables, spans } = entry.phonetics;
  const marked = (index: number) => !!tag && spans.some(span => span.tag === tag && index >= span.start && index < span.end);
  let offset = 0;
  return <span className="phonetic-syllables" aria-hidden="true">
    {syllables.map((part, at) => {
      const start = offset;
      offset += part.length;
      // Подряд идущие выделенные буквы собираем в один <mark>.
      const runs: { text: string; on: boolean }[] = [];
      [...part].forEach((letter, i) => {
        const on = letter !== "-" && marked(start + i);
        const last = runs[runs.length - 1];
        if (last && last.on === on) last.text += letter; else runs.push({ text: letter, on });
      });
      return <span key={at}>
        {at > 0 && !syllables[at - 1].endsWith("-") && <span className="phonetic-dot">·</span>}
        {runs.map((run, i) => run.on ? <mark key={i}>{run.text}</mark> : run.text)}
      </span>;
    })}
  </span>;
}

function HardWord({ entry, tag, playing, listen, showCount }: {
  entry: AnalysedHardWord; tag?: PatternTag; playing: boolean; listen?: (word: string) => void; showCount?: boolean;
}) {
  const often = showCount && entry.count > 1
    ? `${entry.count} ${wordsForm(entry.count, "раз", "раза", "раз")}` : "";
  const body = <>
    <Syllables entry={entry} tag={tag} />
    {often && <span className="phonetic-times" aria-hidden="true">{entry.count}×</span>}
  </>;
  if (!listen) {
    return <span className="phonetic-word" lang={entry.language}>
      <span className="sr-only">{entry.word}{often && `, было трудным ${often}`}</span>{body}
    </span>;
  }
  return <button type="button" className="phonetic-word" lang={entry.language} data-playing={playing}
    aria-label={`Послушать слово «${entry.word}»${often && `, было трудным ${often}`}`} onClick={() => listen(entry.word)}>
    <Volume2 size={18} aria-hidden="true" />{body}
  </button>;
}

function Pattern({ finding, spoken, listen }: { finding: PatternFinding; spoken: string | null; listen?: (word: string) => void }) {
  const copy = PATTERN_COPY[finding.tag];
  const { words, of, lift } = finding.text;
  const against = finding.tag.endsWith("-long") ? "среди всех слов в прочитанных книгах" : "среди слов такой же длины в прочитанных книгах";
  return <li className="phonetic-pattern">
    <h3>{copy.name}</h3>
    <p className="phonetic-evidence">
      В {words} из {of} {wordsForm(of, "трудного слова", "трудных слов", "трудных слов")}: {times(lift)} чаще, чем {against}.
    </p>
    <ul className="phonetic-words" aria-label="Примеры из чтения ребёнка">
      {finding.examples.map(entry => <li key={entry.word}>
        <HardWord entry={entry} tag={finding.tag} playing={spoken === entry.word} listen={listen} />
      </li>)}
    </ul>
    <p className="phonetic-tip">
      <Lightbulb size={18} aria-hidden="true" />
      <span><strong>Что потренировать. </strong>{copy.tip}</span>
    </p>
  </li>;
}

export function PhoneticReport({ profile, sessions }: { profile: ChildProfile; sessions: ReadingSession[] }) {
  const heading = useId();
  const [now] = useState(() => Date.now());
  const since = now - PHONETIC_EVIDENCE.windowDays * DAY_MS;
  const words = useMemo(() => hardWordsOf(sessions, profile.hardWords), [sessions, profile.hardWords]);

  // Языки, на которых есть трудные слова; первым идёт тот, где их больше.
  const languages = useMemo(() => {
    const count = (language: Language) => words.filter(word => word.language === language && word.lastAt >= since).length;
    return LANGUAGES.map(({ value, label }) => ({ value, label, words: count(value) }))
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
    <section className="card phonetic-report" aria-labelledby={heading}>
      <div className="report-section-heading">
        <h2 id={heading}>Фонетический разбор</h2>
        {languages.length > 1 && <div className="report-period" role="group" aria-label="Язык чтения">
          {languages.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={language === value}
              onClick={() => { voice.stop(); setSpoken(null); setSilent(false); setChoice(value); }}>{label}</button>
          ))}
        </div>}
      </div>

      {status === "empty" && <p className="phonetic-summary">
        Пока нет данных. Когда {profile.name} почитает вслух, здесь появятся слова, которые дались труднее всего,
        и подсказки, что потренировать.
      </p>}
      {status === "comparing" && <p className="phonetic-summary" role="status">Сравниваем трудные слова с прочитанными книгами…</p>}
      {status === "collecting" && breakdown && <p className="phonetic-summary">
        Пока мало данных, чтобы говорить о закономерностях. Трудных слов набралось {breakdown.hardWords},
        для разбора нужно хотя бы {PHONETIC_EVIDENCE.minHardWords}.
      </p>}
      {status === "no-baseline" && <p className="phonetic-summary">
        Трудные слова записаны, но сравнить их с прочитанными книгами сейчас не получилось, поэтому закономерности не показываем.
        Загляните позже.
      </p>}
      {status === "no-pattern" && <p className="phonetic-summary">
        Явной закономерности пока не видно: трудные слова разные и не выделяются на фоне прочитанных книг.
        Можно потренировать слова из списка ниже.
      </p>}
      {status === "patterns" && breakdown && <>
        <p className="phonetic-summary">{summaryLine(breakdown.findings.map(finding => finding.tag))}</p>
        <p className="phonetic-count">Трудных слов за последние три месяца: {breakdown.hardWords}.</p>
        <ul className="phonetic-patterns">
          {breakdown.findings.map(finding => <Pattern key={finding.tag} finding={finding} spoken={spoken} listen={listen} />)}
        </ul>
      </>}

      {silent && <p className="phonetic-count" role="status">Не получилось включить озвучку. Проверьте интернет и попробуйте ещё раз.</p>}

      {breakdown && breakdown.recent.length > 0 && <div className="phonetic-recent">
        <h3>Недавние трудные слова</h3>
        <ul className="phonetic-words">
          {breakdown.recent.map(entry => <li key={entry.word}>
            <HardWord entry={entry} playing={spoken === entry.word} listen={listen} showCount />
          </li>)}
        </ul>
      </div>}

      <p className="report-footnote phonetic-note">
        <Info size={16} aria-hidden="true" />
        <span>
          Разбор основан на словах, на которых ребёнок запнулся при чтении вслух: прочитал не с первой попытки или пропустил.
          Это наблюдение по самим словам от четырёх букв, а не замер каждого звука. Чем больше ребёнок читает, тем точнее разбор.
        </span>
      </p>
    </section>
  );
}
