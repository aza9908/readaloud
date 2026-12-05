/** Words used to align illustrations. The reader always displays the original passage. */
export function passageWords(text: string): string {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(" ");
}

export { editionKey } from "../../speech/edition-text.mjs";

export const wordLength = (normalized: string) => normalized ? normalized.split(" ").length : 0;
