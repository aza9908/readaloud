/**
 * taleSafety.mjs — may this text become a book on a child's shelf?
 *
 * Shared by the app (the own-tale sheet checks before saving) and the Bookser server (the book
 * store refuses a custom book that fails, and proofreading and covers never send such a text to
 * the model).
 *
 * Two levels, on purpose:
 *  - the tale itself: swearing (profanity.mjs) and a short list of things no children's tale
 *    needs (sex, hard drugs, self-harm). Folk tales have wolves that eat grandmothers, swords and
 *    «мёд-пиво пил», so childSafe from shyraq-talk.mjs, tuned for a child's chat, would refuse
 *    half the classics and is not used on the text;
 *  - the title, which the cover model draws from: childSafe, the same filter as Shyraq's chat.
 */
import { hasProfanity } from "./profanity.mjs";
import { childSafe } from "./shyraq-talk.mjs";

// JavaScript's \b knows only Latin letters, so word edges are written as letter lookarounds.
const ADULT = [
  /(?<!\p{L})(секс|порн|эроти[кч]|голая грудь|презерват|изнасил)/iu,
  /(?<!\p{L})(секс|порно|жалаңаш|зорла)/iu,
  /(?<!\p{L})(sex(?:ual|y)?|porn\w*|erotic|condom|rape[ds]?)(?!\p{L})/iu,
  /(?<!\p{L})(наркот|героин|кокаин|марихуан|амфетамин|закладк)/iu,
  /(?<!\p{L})(есірткі|героин|кокаин|марихуана)/iu,
  /(?<!\p{L})(cocaine|heroin|meth|marijuana|overdose)(?!\p{L})/iu,
  /(самоуби|суицид|покончить с собой|вскрыть вены)/iu,
  /(өзін-өзі өлтір|суицид)/iu,
  /(suicide|kill (?:myself|himself|herself|yourself)|cut (?:myself|herself|himself))/iu,
];

/** null when the tale may be saved, otherwise why not: "profanity" or "unsafe". */
export function taleProblem(text) {
  const plain = String(text ?? "").normalize("NFKC").replace(/ё/gu, "е");
  if (!plain.trim()) return null;
  if (hasProfanity(plain)) return "profanity";
  return ADULT.some(pattern => pattern.test(plain)) ? "unsafe" : null;
}

/** A title the cover model may draw from: the tale check plus the chat filter. */
export function titleSafe(title) {
  return !taleProblem(title) && childSafe(String(title ?? ""));
}
