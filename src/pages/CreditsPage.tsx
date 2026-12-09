import { useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { SectionHeader } from "@/components/RoomControls";
import { LanguageMark } from "@/components/BookserIcon";
import { BAND_LABEL, AGE_BANDS, type AgeBand } from "@/lib/readingLevel";
import { LANGUAGES, type BookSource, type Language } from "@/lib/types";
import starters from "@/lib/starterBooks.json";
import library from "@/lib/libraryBooks.json";
import { LICENSE_NAME } from "@/lib/bookCredits";

/**
 * «Источники и лицензии»: every built-in book with its author, translator, illustrator,
 * licence and source, as CC BY requires. Addresses are shown as plain text, not links:
 * the page is also reachable from the child's reader, and a children's app must not open
 * outside sites without a parent.
 */

interface Credit {
  id: string;
  title: string;
  language: Language;
  band: AgeBand;
  source: BookSource;
}

const credits: Credit[] = [...library, ...starters].map(book => ({
  id: book.id, title: book.title, language: book.language as Language, band: book.band as AgeBand,
  source: book.source as BookSource,
}));

function Address({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return <p className="credit-address"><span>{label}: </span><span className="credit-url" translate="no">{value}</span></p>;
}

export default function CreditsPage() {
  const [, navigate] = useLocation();
  const focus = new URLSearchParams(useSearch()).get("book");
  const grouped = useMemo(() => LANGUAGES.map(({ value, label }) => ({
    language: value, label,
    books: credits.filter(credit => credit.language === value)
      .sort((a, b) => AGE_BANDS.indexOf(a.band) - AGE_BANDS.indexOf(b.band) || a.title.localeCompare(b.title)),
  })), []);

  useEffect(() => {
    if (!focus) return;
    document.getElementById("credit-" + focus)?.scrollIntoView({ block: "center" });
  }, [focus]);

  const back = () => window.history.length > 1 ? window.history.back() : navigate("/profiles");

  return (
    <main className="section-shell credits-shell">
      <SectionHeader title="Источники и лицензии" onBack={back} />
      <section className="card p-4 space-y-2 credits-intro">
        <p>
          В библиотеке Bookser только тексты и рисунки, которые можно свободно использовать и перерабатывать:
          произведения в общественном достоянии, книги под открытыми лицензиями Creative Commons Attribution (CC BY)
          и пересказы, написанные командой Bookser.
        </p>
        <p>
          Для каждой книги указаны авторы, переводчики, художники, лицензия и адрес источника. Пометка
          «адаптировано» значит, что текст отредактирован: исправлены опечатки и пунктуация, прямая речь
          оформлена без отдельных тире, страницы разбиты по возрасту. Если в книге изменён финал, фраза или
          картинка, это сказано в её подписи. Пересказы народных сказок написаны командой Bookser по мотивам
          народных сюжетов и не повторяют опубликованных обработок.
        </p>
      </section>
      {grouped.map(group => (
        <section key={group.language} className="credits-language" aria-labelledby={"credits-" + group.language}>
          <h2 id={"credits-" + group.language} className="font-display font-extrabold text-xl text-ink dark:text-white">
            <LanguageMark language={group.language} /> {group.label}
          </h2>
          <ul className="credits-list">
            {group.books.map(credit => (
              <li key={credit.id} id={"credit-" + credit.id} className="card credit-entry"
                data-focus={credit.id === focus ? "true" : undefined}>
                <p className="credit-title">
                  <strong lang={credit.language}>{credit.title}</strong>
                  <span className="credit-tags">
                    <span>{BAND_LABEL[credit.band].ru}</span>
                    <span>{LICENSE_NAME[credit.source.license] ?? credit.source.license}</span>
                    {credit.source.adapted && <span>адаптировано</span>}
                  </span>
                </p>
                <p className="credit-attribution">{credit.source.attribution}</p>
                <Address label="Источник" value={credit.source.url} />
                {credit.source.textUrl && credit.source.textUrl !== credit.source.url && <Address label="Текст" value={credit.source.textUrl} />}
                <Address label="Лицензия" value={credit.source.licenseUrl} />
                {credit.source.retrieved && <p className="credit-address"><span>Получено: </span>{credit.source.retrieved}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
