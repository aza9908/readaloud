/**
 * The public site around Shyraq's intro (website only, never in the iOS app): a hero with a phone
 * showing the real reading screen and three benefit chips, then features and parents' questions.
 * The picture has fixed dimensions and loads lazily below the fold, so nothing shifts on load.
 */
import type { ReactNode } from "react";
import { ArrowDown, ChevronDown, Mic, Languages, FileBarChart2 } from "lucide-react";
import { LANDING } from "@/lib/landingCopy";
import type { Language } from "@/lib/types";
import { BookserIcon } from "./BookserIcon";
import readingPhone from "@/assets/landing/reading-phone.webp";

export function LandingHero({ language, onStart, appleMark }: { language: Language; onStart: () => void; appleMark: ReactNode }) {
  const c = LANDING[language] ?? LANDING.ru;
  const chipIcons = [Mic, Languages, FileBarChart2];
  return <section className="landing-hero" aria-labelledby="landing-title" lang={language}>
    <div className="landing-hero-copy">
      <p className="pill-tag landing-tag">{c.tag}</p>
      <h2 id="landing-title" className="landing-title">{c.title}</h2>
      <p className="landing-lead">{c.lead}</p>
      <div className="landing-actions">
        <button type="button" className="world-primary landing-cta" onClick={onStart}>{c.cta}<ArrowDown size={22} strokeWidth={2.6} aria-hidden="true" /></button>
        <button type="button" className="landing-store" disabled aria-disabled="true">
          {appleMark}<span><small>{c.storeSoon}</small>{c.store}</span>
        </button>
      </div>
    </div>
    {/* The callouts sit beside the phone where the figure has room and in a row under it where it
        has not (a container query on the figure), never on the phone's screen. */}
    <figure className="landing-phone">
      <div className="landing-stage">
        <div className="phone-frame">
          <img src={readingPhone} width={390} height={844} alt={c.phone} decoding="async" />
        </div>
        <ul className="landing-chips">
          {c.chips.map((chip, i) => {
            const Icon = chipIcons[i];
            return <li key={chip} className="landing-chip" data-chip={i}><span aria-hidden="true"><Icon size={20} strokeWidth={2.4} /></span>{chip}</li>;
          })}
        </ul>
      </div>
    </figure>
  </section>;
}

export function LandingMore({ language }: { language: Language }) {
  const c = LANDING[language] ?? LANDING.ru;
  return <>
    <section className="landing-section" aria-labelledby="landing-features" lang={language}>
      <h2 id="landing-features" className="section-title">{c.featuresTitle}</h2>
      <ul className="landing-features">
        {c.features.map(f => <li key={f.title} className="kid-card landing-feature">
          <span className="feature-art"><BookserIcon value={f.art} size={64} /></span>
          <h3>{f.title}</h3>
          <p>{f.text}</p>
        </li>)}
      </ul>
    </section>
    <section className="landing-section" aria-labelledby="landing-faq" lang={language}>
      <h2 id="landing-faq" className="section-title">{c.faqTitle}</h2>
      <div className="landing-faq">
        {c.faq.map(item => <details key={item.q} className="kid-card faq-item">
          <summary>{item.q}<ChevronDown size={22} aria-hidden="true" /></summary>
          <p>{item.a}</p>
        </details>)}
      </div>
    </section>
  </>;
}
