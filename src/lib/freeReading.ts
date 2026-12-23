// Exact edition IDs, shared by the shelf and the route guard. A translation,
// a family upload with the same title, or a new catalogue item is not a match.
export const FREE_BOOK_IDS: readonly string[] = [
  "bookser-library-folk-ru-kurochka-ryaba",
  "bookser-library-folk-kk-bauyrsaq",
  "bookser-library-folk-en-gingerbread-man",
];

export function freeDestination(path: string) {
  if (path === "/profiles") return "profiles";
  if (path === "/" || path === "/index.html" || path === "/home" || path === "/library") return "shelf";
  if (path === "/pro") return "parent";
  if (path === "/credits") return "credits";
  const read = /^\/read\/([^/]+)(?:\/(self))?$/.exec(path);
  if (!read || !FREE_BOOK_IDS.includes(read[1])) return "restricted";
  return read[2] ? "self" : "aloud";
}

// When several siblings share a device (or no profile exists yet), first
// show the books. Carry only an allowlisted edition and mode to the picker.
export function freeStoryLink(bookId: string, self: boolean, profileId?: string) {
  if (!FREE_BOOK_IDS.includes(bookId)) return "/";
  if (!profileId) return "/profiles?story=" + bookId + (self ? "&self=1" : "");
  return "/read/" + bookId + (self ? "/self" : "") + "?profile=" + encodeURIComponent(profileId);
}

export function afterReaderSelection(search: string, profileId: string) {
  const params = new URLSearchParams(search);
  const story = params.get("story");
  if (story && FREE_BOOK_IDS.includes(story)) return freeStoryLink(story, params.get("self") === "1", profileId);
  return "/library?profile=" + encodeURIComponent(profileId);
}

export const FREE_COPY = {
  ru: {
    welcome: "Выберите сказку и читайте вместе. Можно начать без аккаунта.",
    start: "Читать 3 сказки бесплатно", note: "Без карты и подписки. Читайте сколько хотите.",
    title: "Выбери сказку", profiles: "Сменить читателя", aloud: "Читать вслух", self: "Читать самому",
    parent: "Я родитель", more: "Вход по родительскому коду",
  },
  kk: {
    welcome: "Ертегіні таңдап, бірге оқыңыз. Аккаунтсыз да бастауға болады.",
    start: "3 ертегіні тегін оқу", note: "Карта да, жазылым да қажет емес. Қалағаныңызша оқыңыз.",
    title: "Ертегіні таңда", profiles: "Оқырманды ауыстыру", aloud: "Дауыстап оқу", self: "Өзім оқу",
    parent: "Мен ата-анамын", more: "Ата-ана кодымен кіру",
  },
  en: {
    welcome: "Pick a story and read together. You can start without an account.",
    start: "Read 3 stories for free", note: "No card or subscription needed. Read as often as you like.",
    title: "Pick a story", profiles: "Switch reader", aloud: "Read aloud", self: "Read on my own",
    parent: "I’m a parent", more: "Enter with your parent PIN",
  },
};
