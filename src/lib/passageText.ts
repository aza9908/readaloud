/** Words used to align illustrations. The reader always displays the original passage. */
export function passageWords(text: string): string {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(" ");
}

/** Deterministic content key for edition lookup, independent of book IDs and page breaks. */
export function editionKey(normalized: string): string {
  let first = 2166136261, second = 5381;
  for (let i = 0; i < normalized.length; i++) {
    const letter = normalized.charCodeAt(i);
    first = Math.imul(first ^ letter, 16777619);
    second = Math.imul(second, 33) ^ letter;
  }
  return normalized.length.toString(36) + "-" + (first >>> 0).toString(36) + "-" + (second >>> 0).toString(36);
}

export const wordLength = (normalized: string) => normalized ? normalized.split(" ").length : 0;
