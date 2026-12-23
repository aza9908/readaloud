// Exact edition IDs, shared by the shelf and the route guard. A translation,
// a family upload with the same title, or a new catalogue item is not a match.
export const FREE_BOOK_IDS: readonly string[] = [
  "bookser-library-folk-ru-kurochka-ryaba",
  "bookser-library-folk-kk-bauyrsaq",
  "bookser-library-folk-en-gingerbread-man",
];

export function freeDestination(path: string) {
  if (path === "/profiles") return "profiles";
  if (path === "/home" || path === "/library") return "shelf";
  if (path === "/credits") return "credits";
  const read = /^\/read\/([^/]+)(?:\/(self))?$/.exec(path);
  if (!read || !FREE_BOOK_IDS.includes(read[1])) return "offer";
  return read[2] ? "self" : "aloud";
}

export const FREE_COPY = {
  ru: {
    welcome: "Три сказки можно читать бесплатно. В Bookser Pro доступны вся библиотека и отчёты для родителей.",
    start: "Читать 3 сказки бесплатно", note: "Без карты и подписки. Читайте сколько хотите.",
    title: "Выбери сказку", profiles: "Сменить читателя", aloud: "Читать вслух", self: "Читать самому",
    more: "Вся библиотека и отчёты для родителей",
  },
  kk: {
    welcome: "Үш ертегіні тегін оқуға болады. Bookser Pro жазылымы толық кітапхана мен ата-аналарға арналған есептерді ашады.",
    start: "3 ертегіні тегін оқу", note: "Карта да, жазылым да қажет емес. Қалағаныңызша оқыңыз.",
    title: "Ертегіні таңда", profiles: "Оқырманды ауыстыру", aloud: "Дауыстап оқу", self: "Өзім оқу",
    more: "Толық кітапхана және ата-аналарға арналған есептер",
  },
  en: {
    welcome: "Read three stories for free. Bookser Pro includes the full library and parent reports.",
    start: "Read 3 stories for free", note: "No card or subscription needed. Read as often as you like.",
    title: "Pick a story", profiles: "Switch reader", aloud: "Read aloud", self: "Read on my own",
    more: "The full library and parent reports",
  },
};
