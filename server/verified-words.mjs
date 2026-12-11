export function validVerifiedPages(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  let count = 0;
  for (const [page, words] of Object.entries(value)) {
    if (!/^(0|[1-9]\d{0,3})$/u.test(page) || !Array.isArray(words)) return false;
    count += words.length;
    if (count > 6000 || words.some(index => !Number.isSafeInteger(index) || index < 0 || index >= 6000)) return false;
  }
  return true;
}

export function mergeVerifiedWords(old, next) {
  const before = validVerifiedPages(old.verifiedPages) ? old.verifiedPages : {};
  const incoming = validVerifiedPages(next.verifiedPages) ? next.verifiedPages : {};
  const verifiedPages = { ...before };
  for (const [page, indices] of Object.entries(incoming)) {
    verifiedPages[page] = [...new Set([...(verifiedPages[page] || []), ...indices])];
  }
  const size = pages => Object.values(pages).reduce((sum, page) => sum + new Set(page).size, 0);
  const oldTotal = old.wordsRead || 0;
  const nextTotal = next.wordsRead || 0;
  const hasVerified = validVerifiedPages(next.verifiedPages);
  const wordsRead = !hasVerified ? Math.max(oldTotal, nextTotal) : Math.max(
    oldTotal, nextTotal, Math.max(0, oldTotal - size(before), nextTotal - size(incoming)) + size(verifiedPages),
  );
  return { wordsRead, ...(hasVerified ? { verifiedPages } : {}) };
}
