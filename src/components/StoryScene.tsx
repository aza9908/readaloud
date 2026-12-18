import { memo, useContext, useState, type CSSProperties } from "react";
import { ArrowUpRight, Compass, Sparkles } from "lucide-react";
import { IllustrationAge } from "./IllustrationAge";
import { SceneExplorer, exploreLabels, type SceneVoice } from "./SceneExplorer";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { agePicture, plateEdition } from "@/lib/ageIllustrations";
import { sceneActivity } from "@/lib/sceneActivities";
import { subjectLabel } from "@/lib/passageSubjects";
import type { Language } from "@/lib/types";
import type { PageIllustration, PageInitial } from "@/lib/pageIllustrations";
import type { AgeBand } from "@/lib/readingLevel";
import { librarySrcSet, SCENE_SIZES, useLibraryHd } from "@/lib/libraryHd";
import { shyrakShell } from "@/lib/shell";

const ornaments = import.meta.glob<string>(["../assets/page-ornaments/*.webp", "!../assets/page-ornaments/4-5--*.webp"], { eager: true, query: "?no-inline", import: "default" });
const labels = { ru: "Буквица", kk: "Бас әріп", en: "Illustrated initial" };
const originalLabel = { ru: "Иллюстрация к странице", kk: "Бет суреті", en: "Illustration for page" };
const detailLabel = { ru: "Деталь из текста", kk: "Мәтіндегі бейне", en: "From this passage" };
const excerptLength: Record<AgeBand, number> = { "6-7": 4, "8-9": 6, "10-11": 10, "12-14": 12 };

function ornamentFor(art: PageInitial, band: AgeBand) {
  return ornaments["../assets/page-ornaments/" + plateEdition(band) + "--" + art.seed % 6 + ".webp"];
}

function Initial({ art, band, guideLanguage }: { art: PageInitial; band: AgeBand; guideLanguage: Language }) {
  const words = art.excerpt.split(" ");
  const count = excerptLength[band];
  const quote = words.length > count ? words.slice(0, count).join(" ").replace(/[….,;:!?]+$/, "") + "…" : art.excerpt;
  return <div className="passage-initial" lang={art.language} role="img" aria-label={labels[guideLanguage] + " " + art.letter + ". " + quote}
    data-palette={art.seed % 5} style={{ "--seal-x": (55 + art.seed % 31) + "%", "--tilt": (art.seed % 57 - 28) + "deg" } as CSSProperties}>
    <img className="initial-ornament" alt="" aria-hidden="true" width={230} height={230}
      src={ornamentFor(art, band)} />
    <span className="initial-letter" aria-hidden="true">{art.letter}</span>
    <span className="initial-quote" aria-hidden="true">{quote}</span>
    <span className="initial-folio" aria-hidden="true">{art.pageNumber}</span>
  </div>;
}

export const StoryScene = memo(function StoryScene({ picture, guideLanguage, onExplore, playing, subscribeVoiceLevel, stop, narrate }: {
  picture: PageIllustration;
  guideLanguage: Language;
  onExplore: (open: boolean) => void;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  stop: () => void;
  narrate?: SceneVoice;
}) {
  const band = useContext(IllustrationAge);
  const [failed, setFailed] = useState<string[]>([]);
  const [exploring, setExploring] = useState(false);
  const [solved, setSolved] = useState(false);
  const language = picture.initial.language;
  const explore = (open: boolean) => { setExploring(open); onExplore(open); };
  const original = picture.originals.find(url => !failed.includes(url));
  const originalShown = useLibraryHd(original);
  const art = picture.art;
  const preferred = art.kind === "initial" ? undefined : agePicture(art, band);
  const src = art.kind === "initial" ? undefined : [preferred, art.page].find(url => url && !failed.includes(url));
  const onError = (url: string) => setFailed(previous => previous.includes(url) ? previous : [...previous, url]);
  const isScene = !original && src && art.kind !== "initial";
  const activity = isScene && art.language === language ? sceneActivity(art.id, language, guideLanguage, art.alt) : undefined;
  const detail = isScene && art.id.startsWith("motif-") ? subjectLabel(art.id, guideLanguage) : undefined;
  const fallback = originalLabel[guideLanguage] + " " + picture.initial.pageNumber;
  const view = original ? (
    <div className="original-mount" style={{ backgroundImage: "url(" + ornamentFor(picture.initial, band) + ")" }}>
      <img width={840} height={560} lang={guideLanguage} decoding="async" referrerPolicy="no-referrer"
        alt={fallback}
        src={originalShown ?? original} srcSet={librarySrcSet(original)} sizes={shyrakShell ? SCENE_SIZES : "(min-width: 58rem) 500px, (min-width: 45rem) 680px, 100vw"}
        onError={() => onError(original)} />
    </div>
  ) : isScene ? (
    <img width={840} height={560} lang={activity || detail || art.language !== language ? guideLanguage : language}
      alt={activity?.description ?? detail ?? (art.language === language ? art.alt : fallback)} decoding="async" src={src}
      onError={() => onError(src)}
      srcSet={src === art.page && art.cover !== art.page ? art.cover + " 360w, " + src + " 840w" : undefined}
      sizes="(min-width: 58rem) 500px, (min-width: 45rem) 680px, 100vw" />
  ) : <Initial art={picture.initial} band={band} guideLanguage={guideLanguage} />;
  return (
    <figure className="story-bookplate reader-illustration" data-age-band={band}
      data-kind={original ? "photo" : isScene ? art.kind : "initial"}
      data-art={original ? "original" : isScene ? art.id : picture.initial.id}
      data-square={isScene && /^(?:plate|motif)-/.test(art.id) || undefined}>
      <div className="reader-picture">{view}</div>
      {(detail || activity) && <figcaption className="reader-picture-footer" lang={guideLanguage}>
        {detail && <span>{detailLabel[guideLanguage]} · {detail}</span>}
        {activity && <button type="button" className="scene-explore-trigger" aria-label={exploreLabels[guideLanguage].open}
          data-solved={solved} onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          explore(true);
        }}>
          {solved ? <Sparkles size={21} aria-hidden="true" /> : <Compass size={21} aria-hidden="true" />}
          <span>{exploreLabels[guideLanguage].open}<small>{solved ? exploreLabels[guideLanguage].solved : exploreLabels[guideLanguage].task}</small></span>
          <ArrowUpRight className="scene-enter-arrow" size={16} aria-hidden="true" />
        </button>}
      </figcaption>}
      {exploring && activity && <SceneExplorer id={art.id} clue={activity.clue} solved={solved} onFound={() => setSolved(true)} language={guideLanguage}
        description={activity.description}
        close={() => explore(false)} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} narrate={narrate} stop={stop}>
        {view}
      </SceneExplorer>}
    </figure>
  );
});
