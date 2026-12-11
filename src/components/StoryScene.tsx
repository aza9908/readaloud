import { memo, useContext, useState, type CSSProperties } from "react";
import { ArrowUpRight, Compass, Sparkles } from "lucide-react";
import { IllustrationAge } from "./IllustrationAge";
import { SceneExplorer, exploreLabels, type SceneVoice } from "./SceneExplorer";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { agePicture, plateEdition } from "@/lib/ageIllustrations";
import { sceneClues } from "@/lib/sceneActivities";
import type { PageIllustration, PageInitial } from "@/lib/pageIllustrations";
import type { AgeBand } from "@/lib/readingLevel";

const ornaments = import.meta.glob<string>(["../assets/page-ornaments/*.webp", "!../assets/page-ornaments/4-5--*.webp"], { eager: true, query: "?no-inline", import: "default" });
const labels = { ru: "Буквица", kk: "Бас әріп", en: "Illustrated initial" };
const originalLabel = { ru: "Иллюстрация к странице", kk: "Бет суреті", en: "Illustration for page" };
const detailLabel = { ru: "Деталь из текста", kk: "Мәтіндегі бейне", en: "From this passage" };
const excerptLength: Record<AgeBand, number> = { "6-7": 4, "8-9": 6, "10-11": 10, "12-14": 12 };

function ornamentFor(art: PageInitial, band: AgeBand) {
  return ornaments["../assets/page-ornaments/" + plateEdition(band) + "--" + art.seed % 6 + ".webp"];
}

function Initial({ art, band }: { art: PageInitial; band: AgeBand }) {
  const words = art.excerpt.split(" ");
  const count = excerptLength[band];
  const quote = words.length > count ? words.slice(0, count).join(" ").replace(/[….,;:!?]+$/, "") + "…" : art.excerpt;
  return <div className="passage-initial" lang={art.language} role="img" aria-label={labels[art.language] + " " + art.letter + ". " + quote}
    data-palette={art.seed % 5} style={{ "--seal-x": (55 + art.seed % 31) + "%", "--tilt": (art.seed % 57 - 28) + "deg" } as CSSProperties}>
    <img className="initial-ornament" alt="" aria-hidden="true" width={230} height={230}
      src={ornamentFor(art, band)} />
    <span className="initial-letter" aria-hidden="true">{art.letter}</span>
    <span className="initial-quote" aria-hidden="true">{quote}</span>
    <span className="initial-folio" aria-hidden="true">{art.pageNumber}</span>
  </div>;
}

export const StoryScene = memo(function StoryScene({ picture, onExplore, playing, subscribeVoiceLevel, stop, narrate }: {
  picture: PageIllustration;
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
  const art = picture.art;
  const preferred = art.kind === "initial" ? undefined : agePicture(art, band);
  const src = art.kind === "initial" ? undefined : [preferred, art.page].find(url => url && !failed.includes(url));
  const onError = (url: string) => setFailed(previous => previous.includes(url) ? previous : [...previous, url]);
  const isScene = !original && src && art.kind !== "initial";
  const clue = isScene && art.language === language ? sceneClues[`${language}:${art.id}`] : undefined;
  const hasDetail = isScene && art.id.startsWith("motif-");
  const view = original ? (
    <div className="original-mount" style={{ backgroundImage: "url(" + ornamentFor(picture.initial, band) + ")" }}>
      <img width={840} height={560} lang={language} decoding="async" referrerPolicy="no-referrer"
        alt={originalLabel[language] + " " + picture.initial.pageNumber}
        src={original} onError={() => onError(original)} />
    </div>
  ) : isScene ? (
    <img width={840} height={560} lang={language}
      alt={art.language === language ? art.alt : originalLabel[language] + " " + picture.initial.pageNumber} decoding="async" src={src}
      onError={() => onError(src)}
      srcSet={src === art.page && art.cover !== art.page ? art.cover + " 360w, " + src + " 840w" : undefined}
      sizes="(min-width: 58rem) 500px, (min-width: 45rem) 680px, 100vw" />
  ) : <Initial art={picture.initial} band={band} />;
  return (
    <figure className="story-bookplate reader-illustration" data-age-band={band}
      data-kind={original ? "photo" : isScene ? art.kind : "initial"}
      data-art={original ? "original" : isScene ? art.id : picture.initial.id}
      data-square={isScene && /^(?:plate|motif)-/.test(art.id) || undefined}>
      <div className="reader-picture">{view}</div>
      {(hasDetail || clue) && <figcaption className="reader-picture-footer" lang={language}>
        {hasDetail && art.language === language && (
          <span lang={language}>{detailLabel[language]} · {art.alt}</span>
        )}
        {clue && <button type="button" className="scene-explore-trigger" aria-label={exploreLabels[language].open}
          data-solved={solved} onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          explore(true);
        }}>
          {solved ? <Sparkles size={21} aria-hidden="true" /> : <Compass size={21} aria-hidden="true" />}
          <span>{exploreLabels[language].open}<small>{solved ? exploreLabels[language].solved : exploreLabels[language].task}</small></span>
          <ArrowUpRight className="scene-enter-arrow" size={16} aria-hidden="true" />
        </button>}
      </figcaption>}
      {exploring && clue && art.kind !== "initial" && <SceneExplorer id={art.id} clue={clue} solved={solved} onFound={() => setSolved(true)} language={language}
        description={art.alt}
        close={() => explore(false)} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} narrate={narrate} stop={stop}>
        {view}
      </SceneExplorer>}
    </figure>
  );
});
