// Stable editorial vocabulary. Omit proper names and rare, user-supplied words.
// Only uncapitalised tokens already in the packaged books can become definition jobs.
export function publicWords(books) {
  const index = {ru:new Map(), kk:new Map(), en:new Map()};
  for (const {language,pages} of books) {
    const words = index[language];
    for (const page of pages) for (const word of page.match(/[\p{L}]+(?:[-’'][\p{L}]+)*/gu) ?? []) {
      if (word.length < 2 || word.length > 40 || word !== word.toLowerCase() || words.has(word)) continue;
      words.set(word,"definition/"+language+"/"+words.size);
    }
  }
  return index;
}
