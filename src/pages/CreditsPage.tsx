import { useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { SectionHeader } from "@/components/RoomControls";
import { LanguageMark } from "@/components/BookserIcon";
import { BAND_LABEL, AGE_BANDS, type AgeBand } from "@/lib/readingLevel";
import { LANGUAGES, type BookSource, type Language } from "@/lib/types";
import starters from "@/lib/starterBooks.json";
import library from "@/lib/libraryBooks.json";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { CREDITS_COPY } from "@/lib/accessCopy";
import { LIBRARY_COPY } from "@/lib/childCopy";
import { PARENT_COPY } from "@/lib/parentDashboardCopy";
import { READER_COPY } from "@/lib/readerCopy";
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
  const { language } = useGuidePreferences();
  const c = CREDITS_COPY[language];
  const ui = READER_COPY[language];
  const licenceNames: Record<string, string> = ui.licenseNames;
  const [, navigate] = useLocation();
  const focus = new URLSearchParams(useSearch()).get("book");
  const grouped = useMemo(() => LANGUAGES.map(({ value }) => ({
    language: value,
    books: credits.filter(credit => credit.language === value)
      .sort((a, b) => AGE_BANDS.indexOf(a.band) - AGE_BANDS.indexOf(b.band) || a.title.localeCompare(b.title)),
  })), []);

  useEffect(() => {
    if (!focus) return;
    document.getElementById("credit-" + focus)?.scrollIntoView({ block: "center" });
  }, [focus]);

  const back = () => window.history.length > 1 ? window.history.back() : navigate("/profiles");

  return (
    <main lang={language} className="section-shell credits-shell">
      <SectionHeader title={PARENT_COPY[language].credits} onBack={back} />
      <section className="card p-4 space-y-2 credits-intro">
        <p>{c.intro}</p>
        <p>{c.notes}</p>
      </section>
      {grouped.map(group => (
        <section key={group.language} className="credits-language" aria-labelledby={"credits-" + group.language}>
          <h2 id={"credits-" + group.language} className="font-display font-extrabold text-xl text-ink dark:text-white">
            <LanguageMark language={group.language} /> {LIBRARY_COPY[language].languages[group.language]}
          </h2>
          <ul className="credits-list">
            {group.books.map(credit => (
              <li key={credit.id} id={"credit-" + credit.id} className="card credit-entry"
                data-focus={credit.id === focus ? "true" : undefined}>
                <p className="credit-title">
                  <strong lang={credit.language}>{credit.title}</strong>
                  <span className="credit-tags">
                    <span>{BAND_LABEL[credit.band][language]}</span>
                    <span>{licenceNames[credit.source.license] ?? LICENSE_NAME[credit.source.license] ?? credit.source.license}</span>
                    {credit.source.adapted && <span>{c.adapted}</span>}
                  </span>
                </p>
                <p className="credit-attribution">{credit.source.attribution}</p>
                <Address label={ui.sourceUrl} value={credit.source.url} />
                {credit.source.textUrl && credit.source.textUrl !== credit.source.url && <Address label={c.text} value={credit.source.textUrl} />}
                <Address label={ui.license} value={credit.source.licenseUrl} />
                {credit.source.retrieved && <p className="credit-address"><span>{c.retrieved}: </span>{credit.source.retrieved}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
