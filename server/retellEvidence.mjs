// The model interprets paraphrases. This independent pass checks its citations,
// never gives extra credit, and never returns a child's transcript to the UI.
const clean = value => value.normalize("NFC").replace(/’/gu, "'").replace(/\s+/gu, " ").trim().toLowerCase();
const tokens = value => value.match(/[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
const boundary = /[\p{L}\p{M}\p{N}'-]/u;

// Do not let a quote hide an immediately adjacent negation ("didn't [move the
// basket]", "[құрғақ] емес"). A second, independent occurrence can still count.
// In Kazakh апар-ма-ды negates апарды. In табады and жабады the б is
// part of the root, not a negative suffix following a consonant.
const negativeVerb = /^.{2,}(?:ма|ме|(?<![аәеёиоөұүуыіэюя])б[ае]|па|пе)(?:й?д[ыі]|[ғг][ае]н|пты|пті)$/u;

function quoted(text, quote) {
  if (tokens(quote).length < 2) return false;
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    const before = text.slice(0, i), after = text.slice(i + quote.length);
    if (boundary.test(before.at(-1) ?? "") || boundary.test(after[0] ?? "")) continue;
    if (/(?:^|[^\p{L}])(?:не|ни|not|no|never|cannot|[a-z]+n't) (?:даже |мог(?:ла|ли)? |смог(?:ла|ли)? |even |really |the )?$/u.test(before)) continue;
    if (/[.!?]$/u.test(quote)) return true;
    if (/^ (?:емес|жоқ|алмады|алмаған|тыйым|болмайды|болмады|не|нельзя|запрещено|not|no|never)(?!\p{L})/u.test(after)) continue;
    if (after.startsWith(" ") && negativeVerb.test(after.match(/^ (\p{L}+)/u)?.[1] ?? "")) continue;
    return true;
  }
  return false;
}

function negative(clause) {
  const words = tokens(clause);
  return words.some((word, i) => {
    if (word === "не" && words[i + 1] === "только" || word === "not" && words[i + 1] === "only") return false;
    return /^(?:не|ни|нет|нельзя|жоқ|емес|not|never|no|cannot|[a-z]+n't)$/u.test(word)
      || negativeVerb.test(word);
  });
}

// Only compare strong lexical opposites in the same fact. "Stayed dry" and
// "didn't get wet" agree, even though only one of them contains a negative.
const contrasts = [
  [/^(?:dry|сух[иоа]|құрғақ)/u, /^(?:wet|soak|drench|намок|промок|мокр|дымқыл|сулан|ылғал)/u],
  [/^(?:allow|permit|можно|разреш|рұқсат)/u, /^(?:forb[ai]d|refus|prohibit|запре|тыйым)/u],
  [/^(?:open|откр|ашты|ашыл)/u, /^(?:close[sd]?$|closing|shut|закр|жапты|жабыл)/u],
];
function opposite(a, b) {
  const matches = (words, pattern) => words.some(word => pattern.test(word));
  return contrasts.some(([x, y]) => matches(a, x) && matches(b, y) || matches(a, y) && matches(b, x));
}

// Local role checks only apply to short, active clauses with one action. A
// different word order alone isn't a reversal in Russian or Kazakh.
function triple(words, language) {
  const [first, second, third, extra] = words.filter(word => !/^(?:the|a|an)$/u.test(word));
  if (!third || extra) return null;
  if (language === "kk") return [first, third, second];
  return [first, second, third];
}
function roleConflict(a, b, language, names) {
  const x = triple(a, language), y = triple(b, language);
  if (!x || !y) return false;
  const [who, verb, what] = x, [actor, action, object] = y;
  const same = (one, two) => one === two || one.length >= 3 && two.length >= 3 && one.slice(0, 3) === two.slice(0, 3);
  if (!same(verb, action)) return false;
  if (names.has(who) && names.has(actor) && who !== actor && same(what, object)) return true;
  if (same(who, actor)) {
    // A claim about selecting one item needs support for that item, too.
    return /^(?:chose|выбра|таңда)/u.test(verb) && !same(what, object);
  }
  if (language === "ru" && ((who === object && what === actor) || /[ую]$/u.test(who) !== /[ую]$/u.test(actor))) return false;
  if (language === "kk" && ![what, object].every(w => /(?:ны|ні|ды|ді|ты|ті)$/u.test(w))) return false;
  return same(who, object) && same(what, actor);
}

function contradicts(source, evidence, language, names) {
  const describe = clause => tokens(clause.replace(/(?<!\p{L})су (?:бол|ти)\p{L}*/gu, "дымқыл"));
  const a = describe(source), b = describe(evidence);
  const negated = negative(source) !== negative(evidence);
  if (!negated && a.join(" ") === b.join(" ")) return false;
  return opposite(a, b) !== negated || roleConflict(a, b, language, names);
}

/** Drop invented story hints. Missing or fabricated retelling quotes earn zero,
 *  retaining the corresponding story point in the denominator. */
export function validateEvidence({ text, retelling, language, points } = {}) {
  if (!["ru", "kk", "en"].includes(language) || typeof text !== "string" || typeof retelling !== "string"
    || !Array.isArray(points) || points.length < 3 || points.length > 6) return null;
  const story = clean(text), said = clean(retelling), validated = [];
  const names = new Set(tokens(text).filter(w => /^\p{Lu}\p{Ll}{2,}$/u.test(w)).map(clean)
    .filter(w => !/^(?:she|they|он[аи]|они|олар|the|his|her)$/u.test(w)));
  // A single fragment cannot both refute a fact and establish a different one.
  // Compare exact short clauses, not longer sentences with multiple events.
  const refuted = new Set(points.filter(p => p?.coverage === "contradiction" && typeof p.evidence === "string")
    .map(p => clean(p.evidence).replace(/[.!?]+$/u, ""))
    .filter(q => q && tokens(q).length <= 6 && quoted(said, q) && said.indexOf(q) === said.lastIndexOf(q)));
  for (const item of points) {
    if (!item || !["full", "partial", "none", "contradiction"].includes(item.coverage)
      || ![1, 2, 3].includes(item.importance) || typeof item.point !== "string" || !item.point.trim() || item.point.length > 120
      || typeof item.source !== "string" || typeof item.evidence !== "string") return null;
    const source = clean(item.source), evidence = clean(item.evidence);
    if (!quoted(story, source)) continue;
    const supported = (item.coverage === "full" || item.coverage === "partial")
      && !refuted.has(evidence.replace(/[.!?]+$/u, "")) && quoted(said, evidence) && !contradicts(source, evidence, language, names);
    validated.push({ point: item.point.trim(), coverage: supported ? item.coverage : "none", importance: item.importance });
  }
  return validated.length ? validated : null;
}
