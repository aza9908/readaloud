/**
 * profanity.mjs — swear words a child's microphone must never turn into text.
 *
 * Shared by the app (reading cursor, warm-up, talk captions, hard-word lists), the Bookser data
 * server (Shyraq's chat rules) and the speech server (transcripts leave the server already
 * filtered; speech/profanity.mjs is a byte-for-byte copy, checked by test/profanity.test.mjs,
 * because the speech service is deployed on its own).
 *
 * The rule is per word, with Unicode letter edges (JavaScript's \b knows only Latin): a word is
 * folded (NFKC, lower case, ё → е, Kazakh letters to their Russian look-alikes, Latin look-alike
 * letters inside a Cyrillic word to Cyrillic), common Russian prefixes are peeled off, and the
 * rest is compared with a short list of roots. The lists are kept short on purpose: a filter
 * that eats «хлеба», «корабля» or «сиқырлы» would break reading, which is worse than a miss.
 *
 * Nothing here logs, counts or stores the words it stops.
 */

/** Latin letters that look Cyrillic; only folded inside a word that has Cyrillic letters. */
const LOOKALIKE = { a: "а", c: "с", e: "е", o: "о", p: "р", x: "х", y: "у", k: "к", m: "м", t: "т", b: "в", h: "н" };
const KAZAKH = { ә: "а", ғ: "г", қ: "к", ң: "н", ө: "о", ұ: "у", ү: "у", һ: "х", і: "и" };

/** Russian prefixes peeled before the root check: за-, по-, на-, от-, вы-, раз- … («заеб…», «отпизд…»). */
// Single «с-» and «в-» are left out on purpose: they turned «себе» and «вебинар» into matches.
const PREFIXES = ["пере", "недо", "разъ", "подъ", "отъ", "объ", "изъ", "съ", "въ", "раз", "рас", "про", "при", "под", "от", "вы", "до",
  "за", "на", "по", "об", "из", "ис", "у", "о"];

/** Roots that start a Russian swear word once prefixes are peeled. Each ends where a letter must follow or the word ends. */
const RU_ROOTS = [
  /^ху[йяеию]/u,                 // х*й and its forms
  /^пизд/u,
  /^пезд/u,
  /^бля(?!х|ш)/u,                // not «бляха», «бляшка»
  /^бляд/u,
  /^[её]б(а|у|л|н|ё|и|е|ы|ок|ли|ть|ут|ет|уч)/u,
  /^[её]п(т|ть)$/u,
  /^муд(ак|ил|оз)/u,
  /^пид(ор|ар|р)/u,
  /^гандон/u,
  /^гондон/u,
  /^шлюх/u,
  /^залуп/u,
  /^манд(а|ой|у|ы|ец|авош)$/u,
  /^сук(а|и|ой|ин|ам)$/u,
  /^сучар/u,
  /^говн/u,
  /^дерьм/u,
  /^жоп/u,
  /^дроч/u,
  /^трах(ать|ал|ну|аю)/u,
];
/** Swear words with a root inside: «долбоё…», «распиздяй». */
const RU_INSIDE = [/долбо[её]б/u, /пизд/u, /(?<=^|[аоуыэъиеюя])[её]бан/u, /ху[йе]с/u, /ху[её]в/u, /блядь/u];

/** Kazakh roots, on the folded form (қ → к, і → и …). */
const KK_ROOTS = [
  /^котак/u,                     // қотақ
  /^сиг(ейин|ем|ип|ен|у|ш)/u,    // сігейін, сігем …
  /^сик(?!ыр|ир|ым)/u,           // сік, but not сиқыр (magic) — folded «сикыр»
  /^амын(ды|а)?$/u,              // амың
  /^кот(ин|ен)$/u,               // көтің, көтен (not көтер)
  /^жалап(тар|ка)?$/u,
  /^сиктир/u,
];

const EN_ROOTS = [
  /^fuck/u, /fucker$/u, /^motherf/u,
  /^shit/u, /bullshit/u,
  /^bitch/u,
  /^cunt/u,
  /^dick(s|head)?$/u,
  /^assholes?$/u, /^arsehole/u,
  /^whores?$/u, /^sluts?$/u,
  /^fag(s|got|gots)?$/u,
  /^wank/u,
];

/** The form compared: NFKC, lower case, ё → е, look-alike letters folded. */
export function foldWord(raw) {
  let word = String(raw ?? "").normalize("NFKC").toLowerCase().replace(/[̀-ͯ]/gu, "").replace(/ё/gu, "е");
  word = word.replace(/[^\p{L}]+/gu, "");
  if (/\p{Script=Cyrillic}/u.test(word)) {
    word = [...word].map(ch => KAZAKH[ch] ?? LOOKALIKE[ch] ?? ch).join("");
  }
  return word;
}

function ruRoot(word) {
  if (RU_INSIDE.some(pattern => pattern.test(word))) return true;
  // Peel up to two prefixes («по-на-ху…», «рас-пиз-дяй» is caught by RU_INSIDE).
  const stems = new Set([word]);
  for (let depth = 0; depth < 2; depth++) {
    for (const stem of [...stems]) {
      for (const prefix of PREFIXES) {
        if (stem.length > prefix.length + 2 && stem.startsWith(prefix)) stems.add(stem.slice(prefix.length).replace(/^[ъь]/u, ""));
      }
    }
  }
  for (const stem of stems) if (RU_ROOTS.some(pattern => pattern.test(stem))) return true;
  return false;
}

/** Does this single word swear? Hyphenated words are checked part by part. */
export function isProfane(raw) {
  const text = String(raw ?? "");
  if (/[-‐‑]/u.test(text)) return text.split(/[-‐‑]+/u).some(part => part && isProfane(part));
  const word = foldWord(text);
  if (word.length < 3) return false;
  if (/\p{Script=Cyrillic}/u.test(word)) return ruRoot(word) || KK_ROOTS.some(pattern => pattern.test(word));
  return EN_ROOTS.some(pattern => pattern.test(word));
}

/** Words of a text, with their positions; letters and combining marks, joined by inner hyphens or apostrophes. */
const WORD = /[\p{L}\p{M}]+(?:[-‐‑'’][\p{L}\p{M}]+)*/gu;

/** True when any word of the text swears. */
export function hasProfanity(text) {
  for (const match of String(text ?? "").matchAll(WORD)) if (isProfane(match[0])) return true;
  return false;
}

/**
 * Replace every swearing word with `replacement` (default "[unk]", the token the reading cursor
 * and the warm-up already treat as "not understood"). Words in `allowed` (folded forms, e.g. the
 * words of the page being read) are kept: a book may say «сука» about a tree branch.
 */
export function replaceProfanity(text, replacement = "[unk]", allowed) {
  return String(text ?? "").replace(WORD, word => isProfane(word) && !allowed?.has(foldWord(word)) ? replacement : word);
}

/** For display and storage: each swearing word becomes "***". */
export function maskProfanity(text) {
  return replaceProfanity(text, "***");
}

/** For a transcript that goes on to a recogniser-facing consumer: swearing words become "[unk]". */
export function dropProfanity(text, allowed) {
  return replaceProfanity(text, "[unk]", allowed);
}
