import starters from "./starterBooks.json";
import type { Book, Language } from "./types";
import coastCover from "@/assets/worlds/golden-coast-192.webp";
import coastPage from "@/assets/worlds/golden-coast-576.webp";
import turnipCover from "@/assets/worlds/turnip-garden-192.webp";
import turnipPage from "@/assets/worlds/turnip-garden-720.webp";
import rocketCover from "@/assets/worlds/rocket-garden-192.webp";
import rocketPage from "@/assets/worlds/rocket-garden-720.webp";

export type JacketBook = Pick<Book, "language" | "title"> & Partial<Pick<Book, "coverEmoji" | "coverUrl" | "pageImages" | "isCustom" | "origin" | "pages">>;
export interface StoryArt {
  id: string;
  cover: string;
  page: string;
  alt: string;
  kind: "scene" | "model";
  language: Language;
}

const pictures = import.meta.glob<string>("../assets/stories/*.webp", { eager: true, import: "default" });
function scene(id: string, alt: string, language: Language = "ru"): StoryArt {
  return { id, alt, language, kind: "scene", cover: pictures[`../assets/stories/${id}-360.webp`], page: pictures[`../assets/stories/${id}-840.webp`] };
}

export const bruno = [
  scene("bruno-library", "Bruno visits the forest library.", "en"),
  scene("bruno-oak", "Bruno reads beneath the old oak tree.", "en"),
  scene("bruno-discovery", "Bruno finds an old star atlas behind a shelf.", "en"),
  scene("bruno-atlas", "Bruno traces the constellations in the open atlas.", "en"),
  scene("bruno-night", "Bruno looks up at the stars above the forest.", "en"),
  scene("bruno-friends", "Bruno shares his book with his woodland friends.", "en"),
];
const coast: StoryArt = { id: "golden-coast", cover: coastCover, page: coastPage, kind: "model", language: "kk", alt: "Теңіз жағасындағы балықшының үйі." };
const rocket: StoryArt = { id: "rocket-garden", cover: rocketCover, page: rocketPage, kind: "model", language: "en", alt: "A rocket stands ready to explore the stars." };
const turnip: StoryArt = { id: "turnip-garden", cover: turnipCover, page: turnipPage, kind: "model", language: "ru", alt: "Большая репка в огороде." };

const woodland = scene("woodland-path", "Тропинка в сказочном лесу.");
const underwater = scene("underwater", "Small golden fish swim through a sunlit coral reef.", "en");
const steppe = scene("open-steppe", "Далада шөптің арасымен бұлақ ағып жатыр.", "kk");
const atlas = scene("atlas-desk", "Глобус и атлас на столе путешественника.");
const fox = scene("fox-hare", "Қоян мен түлкі орман соқпағында.", "kk");
const dragon = scene("ember", "Ember the little dragon reads a book.", "en");
const bunny = scene("benny", "Benny the rabbit sets out on his adventure.", "en");
const cottage = scene("teremok", "Лесные звери собираются у теремка.");

const titles: Record<string, StoryArt> = {
  "ru:колобок": scene("kolobok", "Колобок на подоконнике, за ним видна лесная тропинка."),
  "ru:теремок": cottage,
  "ru:маша и медведь": scene("masha", "Маша и медведь у лесной избушки."),
  "ru:репка": turnip,
  "ru:сказка о рыбаке и рыбке": { ...coast, language: "ru", alt: "Домик рыбака на берегу моря." },
  "en:stars and rockets": rocket,
  "en:dragon's reading quest": dragon,
  "en:the bear who loved books": bruno[0],
  "en:friends under the sea": underwater,
  "en:bunny's big adventure": bunny,
  "kk:ер төстік": scene("ertostik", "Ер Төстік атпен сапарға шығады.", "kk"),
  "kk:алдар көсе": scene("aldar", "Алдар Көсе ауылда әңгіме айтып отыр.", "kk"),
  "kk:қоян мен түлкі": fox,
  "kk:алтын балық": coast,
  "kk:ақылды қыз": scene("aisulu", "Қыз киіз үйдің алдында кітап оқып отыр.", "kk"),
};

const stars = scene("star-dome", "Латунный телескоп на холме под звёздами.");
const castle = scene("storybook-castle", "Каменный мост ведёт к замку с медными башнями.");
const lion = scene("lion-grove", "Львёнок наблюдает за бабочкой под акацией.");
const studio = scene("paint-studio", "Кисточки, краски и деревянная птица на столе художника.");

const motifs: Record<string, StoryArt> = {
  "🌐": atlas, "🗺️": atlas, "🎨": studio, "🦊": fox, "🐰": bunny,
  "🐇": bunny, "🐻": bruno[1], "🦁": lion, "🏠": cottage, "🏰": castle, "🐉": dragon,
  "🚀": rocket, "🌟": stars, "🌊": underwater, "🐟": underwater, "⚔️": steppe, "✨": stars, "⛵": coast,
};

const subjectCovers: [RegExp, StoryArt][] = [
  [/космос|ракет|rocket|ғарыш|зымыран/i, rocket],
  [/зв[её]зд|созвезд|астроном|star |stars|constellation|жұлдыз/i, stars],
  [/океан|подвод|морск|ocean|undersea|coral|теңіз|мұхит/i, underwater],
  [/корабл|парус|sailboat|желкен/i, coast],
  [/дракон|dragon|айдаһар/i, dragon],
  [/замок|замке|castle|қамал/i, castle],
  [/заяц|зайч|rabbit|bunny|қоян/i, bunny],
  [/forest|woodland|лесн|медве|орман|аю/i, woodland],
  [/степь|степи|steppe|дала/i, steppe],
  [/атлас|atlas|географ|geograph|карта/i, atlas],
  [/худож|краски|paint|сурет/i, studio],
];

export function titleKey(language: Language, title: string) {
  return language + ":" + title.trim().toLowerCase().replace(/[’‘]/g, "'");
}
const starterMotifs = new Map(starters.map(book => [titleKey(book.language as Language, book.title), book.coverEmoji]));

/** True when the title has a cover painted for it (kept even when the book gains page pictures). */
export function hasTitleArt(book: Pick<JacketBook, "language" | "title">) {
  return Object.prototype.hasOwnProperty.call(titles, titleKey(book.language, book.title));
}

export function jacketArt(book: JacketBook): StoryArt {
  const key = titleKey(book.language, book.title);
  const catalog = titles[key];
  const generic = !book.coverEmoji || ["📖", "📚", "🌐", "✨"].includes(book.coverEmoji);
  if (catalog && (!book.isCustom || generic || book.coverEmoji === starterMotifs.get(key))) return catalog;
  // Imported books often carry only the old generic book or globe symbol.
  const motif = book.coverEmoji;
  if (generic) {
    const subject = subjectCovers.find(([match]) => match.test(book.title));
    if (subject) return subject[1];
  }
  return motif && Object.prototype.hasOwnProperty.call(motifs, motif) ? motifs[motif] : patternCover(book);
}

/**
 * A book without art of its own and without a matching subject gets a cover drawn from its title:
 * the colours, the ornament and (for a generic symbol) the emblem follow a hash of the title, so two
 * books never share the one stock picture of an open book on a desk (owner, 2026-12-10).
 */
const palettes: [string, string, string][] = [
  ["#f6d58e", "#e59a5b", "#fff6e3"], ["#bfe0c9", "#6fa98b", "#f2fbf4"], ["#c9dcf2", "#7095c4", "#f1f6fd"],
  ["#f3c3c0", "#cf7c78", "#fff1ef"], ["#e2d2f0", "#9a7cc2", "#f8f2fd"], ["#f8e3a3", "#c9a23b", "#fffaea"],
  ["#bfe6e4", "#4f9f9c", "#effafa"], ["#f5cfa6", "#c47a46", "#fff4e8"], ["#d7e7b3", "#86a64a", "#f7fbec"],
  ["#f0c9dc", "#b8698f", "#fdf0f6"], ["#cfd8f5", "#6a7cc9", "#f2f4fd"], ["#e9dcc4", "#a98858", "#fbf6ec"],
];
const ornaments = [
  // Koshkar-muiz curls (Kazakh ram's horn ornament)
  '<path d="M-14 8c0-12 10-18 18-12 6 5 1 12-4 9M14 8c0-12-10-18-18-12" fill="none" stroke-width="3" stroke-linecap="round"/>',
  '<circle r="5"/><circle cx="18" cy="18" r="2.5"/>',
  '<path d="M0-9l2.6 6 6.4.6-4.9 4.2 1.5 6.3L0 4.8-5.6 8.1l1.5-6.3L-9-2.4l6.4-.6z"/>',
  '<path d="M-16 0q8-10 16 0t16 0" fill="none" stroke-width="3" stroke-linecap="round"/>',
  '<path d="M0-10C7-4 7 4 0 10-7 4-7-4 0-10z"/>',
  '<path d="M0-9L9 0 0 9-9 0z" fill="none" stroke-width="3"/>',
];
const emblems = ["🌙", "🌷", "🦋", "🐞", "🍎", "🎈", "🪁", "🐚", "🌈", "⛵", "🦉", "🌻", "🐢", "🍄", "🪶", "🐿️"];
const genericSymbols = new Set(["📖", "📚", "🌐", "✨"]);

function titleHash(text: string) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
  return hash;
}

export function patternCover(book: Pick<JacketBook, "language" | "title" | "coverEmoji">): StoryArt {
  const hash = titleHash(titleKey(book.language, book.title));
  const [light, deep, paper] = palettes[hash % palettes.length];
  const ornament = ornaments[(hash >>> 8) % ornaments.length];
  const emblem = book.coverEmoji && !genericSymbols.has(book.coverEmoji) ? book.coverEmoji : emblems[(hash >>> 12) % emblems.length];
  const angle = (hash >>> 16) % 4 * 15;
  const tiles: string[] = [];
  for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) {
    tiles.push(`<use href="#o" x="${x * 44 + (y % 2) * 22 - 10}" y="${y * 44 - 8}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 240"><defs>` +
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${deep}"/></linearGradient>` +
    `<g id="o" fill="${paper}" stroke="${paper}" opacity=".32">${ornament}</g></defs>` +
    `<rect width="360" height="240" fill="url(#g)"/><g transform="rotate(${angle} 180 120)">${tiles.join("")}</g>` +
    `<circle cx="180" cy="120" r="70" fill="${paper}" opacity=".92"/><circle cx="180" cy="120" r="78" fill="none" stroke="${paper}" stroke-width="3" opacity=".7"/>` +
    `<text x="180" y="122" font-size="78" text-anchor="middle" dominant-baseline="central">${emblem}</text></svg>`;
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  return { id: "pattern-" + hash.toString(36), cover: url, page: url, alt: book.title, kind: "scene", language: book.language };
}
