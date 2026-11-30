import { memo, useState } from "react";
import type { PageIllustration } from "@/lib/pageIllustrations";

export const StoryScene = memo(function StoryScene({ picture }: { picture: PageIllustration }) {
  const [failed, setFailed] = useState<string[]>([]);
  const { art, originals } = picture;
  const original = originals.find(url => !failed.includes(url));
  return (
    <figure className="story-bookplate reader-illustration" data-kind={original ? "photo" : art.kind} data-art={original ? "original" : art.id}>
      {original ? (
        <img width={840} height={560} alt="" decoding="async" referrerPolicy="no-referrer"
          src={original} onError={() => setFailed(previous => [...previous, original])} />
      ) : art.kind === "table" ? (
        <div className="reading-table" role="img" aria-label={art.alt} lang={art.language} data-reversed={art.reversed}>
          <img className="table-backdrop" src={art.backdrop} alt="" />
          {art.accent && <img className="table-accent" src={art.accent.src} alt="" style={{ left: art.accent.left + "%" }} />}
          <img className="table-detail" src={art.detail} alt="" />
          <img className="table-hero" src={art.hero} alt="" />
        </div>
      ) : (
        <img width={840} height={560} lang={art.language} alt={art.alt} decoding="async" src={art.page}
          srcSet={art.kind === "scene" && art.page !== art.cover ? `${art.cover} 360w, ${art.page} 840w` : undefined}
          sizes="(min-width: 58rem) 400px, (min-width: 45rem) 680px, 100vw" />
      )}
    </figure>
  );
});
