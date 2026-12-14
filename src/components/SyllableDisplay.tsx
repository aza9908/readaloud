import type { ReactNode } from "react";
import { separatorBefore } from "@/lib/syllableDisplay";

/** Keep the book's own hyphen in the text. Only its CSS margins distinguish it from a syllable break. */
export function wordHyphens(text: string): ReactNode {
  if (!/[-‐‑]/u.test(text)) return text;
  return text.split(/([-‐‑])/u).map((part, i) => i % 2
    ? <span key={i} className="word-hyphen">{part}</span> : part);
}

/** Render inside the original word target. A labelled button announces the unsplit word. */
export function syllableContent(word: string, pieces: string[] | null, labelled = false): ReactNode {
  if (!pieces) return /[\p{L}\p{M}][-‐‑]\p{L}/u.test(word) ? wordHyphens(word) : word;
  // Prefer the printed hyphen for a line break. Within a half that is
  // wider than the phone, the existing syllable wrap still applies.
  const chunks: ReactNode[] = [];
  let group: ReactNode[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const boundary = i + 1 < pieces.length && !separatorBefore(pieces, i + 1);
    group.push(<span key={i} className={separatorBefore(pieces, i) ? "syl syl-sep" : "syl"}
      aria-hidden={labelled || undefined}>{boundary ? wordHyphens(pieces[i]) : pieces[i]}</span>);
    if (boundary || (i === pieces.length - 1 && chunks.length)) {
      chunks.push(<span key={i} className="syl-unit">{group}</span>);
      group = [];
    }
  }
  return chunks.length ? chunks : group;
}
