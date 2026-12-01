/** Deterministic content key for edition lookup, independent of book IDs and page breaks. */
export function editionKey(normalized) {
  let first = 2166136261, second = 5381;
  for (let i = 0; i < normalized.length; i++) {
    const letter = normalized.charCodeAt(i);
    first = Math.imul(first ^ letter, 16777619);
    second = Math.imul(second, 33) ^ letter;
  }
  return normalized.length.toString(36) + "-" + (first >>> 0).toString(36) + "-" + (second >>> 0).toString(36);
}

export function reviewedEdition(pages, edition) {
  if (!Array.isArray(pages) || !pages.length || !pages.every(p => typeof p === "string") ||
      !edition || !Array.isArray(edition.pages) || edition.pages.length !== pages.length ||
      !edition.pages.every(p => typeof p === "string" && p.trim()) || typeof edition.title !== "string" ||
      !edition.title.trim() || edition.source !== editionKey(pages.join("\n\f\n"))) return null;
  return edition;
}
