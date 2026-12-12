/**
 * The public site around Shyraq's intro (website only, never in the iOS app): a hero with a phone
 * showing a sample from the child's bookshelf and three benefits, then features and parents' questions.
 */
import { Fragment, lazy, Suspense, useState, type ReactNode } from "react";
import { ArrowDown, BookOpen, ChevronDown, AudioLines, Bookmark, ChevronLeft, MessageCircle, Mic, Moon, Sparkles, Volume2, Languages, FileBarChart2 } from "lucide-react";
import { LANDING } from "@/lib/landingCopy";
import { GUIDE_PANEL_COPY, PAGE_REWARDS_COPY, READER_COPY, WORD_HELP_COPY } from "@/lib/readerCopy";
import { shownWithHyphens } from "@/lib/syllableDisplay";
import type { Language } from "@/lib/types";
import { BookserIcon } from "./BookserIcon";
import { ShyraqAvatar } from "./ShyraqAvatar";
import hen from "@/assets/library/kurochka-01.webp";
import camel from "@/assets/library/camel-horns-01.webp";
import henny from "@/assets/library/henny-penny-01.webp";

const pageArt = { ru: hen, kk: camel, en: henny };
const silentPreview = () => () => undefined;
const SampleReader = lazy(() => import("./SampleReader"));

// At thumbnail size the entire phone is one target. The same controls open at touch size.
function ReadingSample({ language }: { language: Language }) {
  const sample = LANDING[language].sample;
  const c = READER_COPY[language], guide = GUIDE_PANEL_COPY[language];
  const words = sample.text.split(" ");
  return <div className="phone-screen" aria-hidden="true">
    <div className="phone-book">
      <span className="phone-round"><ChevronLeft /></span>
      <div><strong>{sample.title}</strong><small>{sample.page} · <u>{c.source}</u></small></div>
      <span className="phone-round"><Moon /></span>
    </div>
    <div className="phone-options">
      <span className="phone-size"><b>A−</b><b>A+</b></span>
      <span>0%　0:00 · 0 {c.wpm}</span>
      <span className="phone-coins"><BookserIcon value="coins" />12</span>
    </div>
    <div className="phone-progress" />
    <div className="phone-page">
      <div className="phone-leaf">
        <small><Volume2 />{WORD_HELP_COPY[language].tap}</small>
        <p className="phone-passage">{words.map((word, i) => <Fragment key={i}>
          {i > 0 && " "}<span data-state={!i ? "current" : undefined}>{shownWithHyphens(word, language)}</span>
        </Fragment>)}</p>
      </div>
      <img className="phone-art" src={pageArt[language]} width={960} height={640} alt="" decoding="async" />
    </div>
    <div className="phone-guide">
      <ShyraqAvatar subscribeVoiceLevel={silentPreview} mood="encourage" playing={false} />
      <p><strong>{guide.title}</strong>{guide.ready}</p>
      <span className="phone-round"><MessageCircle /></span>
    </div>
    <div className="phone-reward"><BookserIcon value="coins" />{PAGE_REWARDS_COPY[language].title}<b>0 / {words.length}</b></div>
    <div className="phone-activity"><Mic />{c.read}</div>
    <div className="phone-tools">
      <span><Sparkles />{c.warmup}</span><span><BookOpen />{c.words}</span>
      <span><AudioLines />{c.sounds}</span><span><Bookmark />{c.stop}</span>
    </div>
  </div>;
}

export function LandingHero({ language, onStart, appleMark, onPreview }: { language: Language; onStart: () => void; appleMark: ReactNode; onPreview?: () => void }) {
  const c = LANDING[language] ?? LANDING.ru;
  const [open, setOpen] = useState(false);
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
    {/* The callouts stand at the sides of the phone, staggered left, right, left. They may touch the
        frame and a thin edge strip of the screen, never its text, buttons or Shyraq (test/layoutChecks.mjs).
        The frame draws the status bar and home indicator around the sample, so the camera island
        sits over the status bar and never over the app. */}
    <figure className="landing-phone">
      <div className="landing-stage">
        <div className="phone-frame">
          <div className="phone-status" aria-hidden="true">
            <span className="phone-time">9:41</span>
            <svg className="phone-icons" viewBox="0 0 68 12" fill="currentColor">
              <rect x="0" y="8" width="3" height="4" rx="1" /><rect x="4.5" y="6" width="3" height="6" rx="1" />
              <rect x="9" y="3.5" width="3" height="8.5" rx="1" /><rect x="13.5" y="1" width="3" height="11" rx="1" />
              <path d="M30 3.2a10 10 0 0 1 12.6 0l-1.5 1.6a7.8 7.8 0 0 0-9.6 0zm2.4 2.6a6.4 6.4 0 0 1 7.8 0l-1.5 1.6a4.2 4.2 0 0 0-4.8 0zm2.4 2.6a2.8 2.8 0 0 1 3 0L36.3 10z" />
              <rect x="44.5" y=".75" width="20" height="10.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".45" />
              <rect x="46.3" y="2.5" width="14.5" height="7" rx="1.6" /><rect x="65.7" y="4" width="1.6" height="4" rx=".8" opacity=".45" />
            </svg>
          </div>
          <ReadingSample language={language} />
          <button className="phone-open" type="button" aria-label={c.phone} aria-haspopup="dialog"
            onClick={() => { onPreview?.(); setOpen(true); }} />
          <div className="phone-home" aria-hidden="true" />
        </div>
        <ul className="landing-chips">
          {c.chips.map((chip, i) => {
            const Icon = chipIcons[i];
            return <li key={chip} className="landing-chip" data-chip={i}><span aria-hidden="true"><Icon strokeWidth={2.4} /></span>{chip}</li>;
          })}
        </ul>
      </div>
    </figure>
    {open && <Suspense fallback={<span role="status">{READER_COPY[language].loading}</span>}>
      <SampleReader key={language} language={language} onClose={() => setOpen(false)} />
    </Suspense>}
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
