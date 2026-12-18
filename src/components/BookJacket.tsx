import { IllustrationAge } from "./IllustrationAge";
import { agePicture, plateEdition } from "@/lib/ageIllustrations";
import { storySequences } from "@/lib/storySequences";
import { useContext, useMemo, useState } from "react";
import { assignedImage } from "@/lib/pageOriginals";
import { pageIllustrations } from "@/lib/pageIllustrations";
import { hasTitleArt, jacketArt, titleKey, type JacketBook } from "@/lib/storyArt";
import { revealOnLoad } from "@/lib/motion";
import { librarySrcSet } from "@/lib/libraryHd";
import proseCover from "@/assets/library/turgenev-prose-cover.webp";

export function BookJacket({ book, sizes = "80px" }: { book: JacketBook; sizes?: string }) {
  const [broken, setBroken] = useState<string[]>([]);
  const band = useContext(IllustrationAge);
  const opening = useMemo(() => book.pages?.length
    ? pageIllustrations({ ...book, pages: book.pages })[0]?.art : undefined, [book]);
  const art = opening?.kind === "scene" ? opening : jacketArt(book);
  const first = opening?.kind === "scene" ? opening : !book.pages?.length ? storySequences[titleKey(book.language, book.title)]?.[0] : undefined;
  const edition = first && plateEdition(band) !== "8-9" ? agePicture(first, band) : undefined;
  const src = edition && !broken.includes(edition) ? edition : art.cover;
  // A title with its own painted cover keeps it; page pictures stand in only for books without one.
  const pagePictures = book.coverUrl || book.isCustom || !hasTitleArt(book) ? book.pageImages ?? [] : [];
  // Older imported copies lack the library cover URL and otherwise get an emoji.
  // Keep family photos and explicitly chosen custom covers ahead of the bundled art.
  const restoreProse = titleKey(book.language, book.title) === "ru:стихотворения в прозе"
    && (!book.isCustom || !book.coverEmoji || ["📖", "📚", "✨", "🌐", "🦋", "🕊️"].includes(book.coverEmoji));
  const photo = [book.coverUrl, ...pagePictures]
    .map(url => assignedImage(book, url)).find(url => url && !broken.includes(url))
    ?? (restoreProse && !broken.includes(proseCover) ? proseCover : undefined);
  return (
    <span className="book-jacket" aria-hidden="true" data-age-band={band} data-art={photo ? "original" : art.id} data-kind={photo ? "photo" : art.kind}>
      <img ref={revealOnLoad} className="jacket-picture" alt="" width={360} height={240} loading="lazy" decoding="async"
        referrerPolicy="no-referrer" src={photo || src}
        srcSet={photo ? librarySrcSet(photo) : src === art.cover && art.cover !== art.page && art.kind === "scene" ? `${art.cover} 360w, ${art.page} 840w` : undefined}
        sizes={sizes}
        onError={photo || src !== art.cover ? () => setBroken(previous => [...previous, photo || src]) : undefined} />
    </span>
  );
}

export function JacketPreview({ books }: { books: JacketBook[] }) {
  return <div className="jacket-preview" aria-hidden="true">
    {books.slice(0, 3).map((book, i) => <BookJacket book={book} key={i + book.title} sizes="90px" />)}
  </div>;
}
