import { useContext, useMemo, useState } from "react";
import { IllustrationAge } from "./IllustrationAge";
import { revealOnLoad } from "@/lib/motion";
import { selectJacket } from "@/lib/bookJackets";
import type { JacketBook } from "@/lib/storyArt";

export function BookJacket({ book, sizes = "80px" }: { book: JacketBook; sizes?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const band = useContext(IllustrationAge);
  const { id, kind, src, srcSet } = useMemo(() => selectJacket(book, band, failed), [book, band, failed]);
  return (
    <span className="book-jacket" aria-hidden="true" data-age-band={band} data-art={id} data-kind={kind}>
      <img key={srcSet ?? src} ref={revealOnLoad} className="jacket-picture" alt="" width={360} height={240} loading="lazy" decoding="async"
        referrerPolicy="no-referrer" srcSet={srcSet} sizes={sizes} src={src}
        onError={id.startsWith("pattern-") ? undefined : () => setFailed(previous => [...previous, srcSet ?? src])} />
    </span>
  );
}

export function JacketPreview({ books }: { books: JacketBook[] }) {
  return <div className="jacket-preview" aria-hidden="true">
    {books.slice(0, 3).map((book, i) => <BookJacket book={book} key={i + book.title} sizes="90px" />)}
  </div>;
}
