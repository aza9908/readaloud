import type { Language } from "./types";

const layers = import.meta.glob<string>("../assets/reading-table/*.webp", { eager: true, import: "default" });
const layer = (name: string) => layers[`../assets/reading-table/${name}.webp`];
const rooms = ["library", "greenhouse", "boathouse", "observatory", "yurt", "workshop"];

const objects = {
  book: ["раскрытая книга", "ашық кітап", "an open book"],
  globe: ["глобус", "глобус", "a globe"],
  notebook: ["блокнот с карандашом", "қарындаш пен қойын дәптер", "a notebook and pencil"],
  compass: ["латунный компас", "жез құбылнама", "a brass compass"],
  rocket: ["модель ракеты", "зымыранның үлгісі", "a model rocket"],
  telescope: ["телескоп", "телескоп", "a telescope"],
  fern: ["папоротник в горшке", "құмырадағы қырықжапырақ", "a potted fern"],
  shell: ["морская раковина", "теңіз бақалшағы", "a seashell"],
  horse: ["деревянная лошадка", "ағаш ат", "a carved wooden horse"],
  cottage: ["игрушечный домик", "ойыншық үйшік", "a miniature cottage"],
  brushes: ["стаканчик с кистями", "қылқаламдар", "a pot of paintbrushes"],
  gears: ["часовой механизм", "сағат механизмі", "a clockwork mechanism"],
} as const;
type ObjectName = keyof typeof objects;
const allObjects = Object.keys(objects) as ObjectName[];

interface Theme { cue: RegExp; focus: ObjectName[]; rooms: string[] }
const themes: Theme[] = [
  { cue: /ракет|космо|астроном|зв[её]зд|ғарыш|жұлдыз|зымыран|rocket|planet|star\b|stars\b|galax/i, focus: ["rocket", "telescope", "globe"], rooms: ["observatory", "workshop"] },
  { cue: /океан|мор[еяск]|рыб|теңіз|балық|мұхит|көл|ocean|sea\b|reef|fish|turtle/i, focus: ["shell", "compass", "globe"], rooms: ["boathouse", "library"] },
  { cue: /лес|дерев|сад|огород|орман|ағаш|бақша|forest|tree|garden|meadow|woodland/i, focus: ["fern", "cottage", "notebook"], rooms: ["greenhouse", "workshop"] },
  { cue: /степ|дала|атпен|жылқы|киіз|steppe|horse|yurt/i, focus: ["horse", "compass", "notebook"], rooms: ["yurt", "greenhouse"] },
  { cue: /карт[аыу]|путешеств|саяхат|жолға|atlas|travel|island|voyage|geograph/i, focus: ["globe", "compass", "notebook"], rooms: ["boathouse", "library"] },
  { cue: /крас[коч]|худож|сурет|бояу|paint|painter|artist/i, focus: ["brushes", "notebook", "book"], rooms: ["workshop", "greenhouse"] },
  { cue: /технолог|компьют|программ|механ|ғылым|есеп|робот|coding|engineer|science|technolog|\bai\b/i, focus: ["gears", "notebook", "telescope"], rooms: ["workshop", "observatory"] },
];
const library: Theme = { cue: /книг|кітап|book/i, focus: ["book", "notebook", "globe", "brushes"], rooms: ["library", "workshop"] };

export interface ReadingTable {
  kind: "table";
  id: string;
  backdrop: string;
  hero: string;
  detail: string;
  accent?: { src: string; left: number };
  reversed: boolean;
  language: Language;
  alt: string;
}

function* arrangements(theme: Theme, seed: number, language: Language): Generator<ReadingTable> {
  const backgrounds = [...theme.rooms, ...rooms.filter(room => !theme.rooms.includes(room))];
  const first = seed % theme.focus.length;
  const focus = [...theme.focus.slice(first), ...theme.focus.slice(0, first)];
  const remaining = allObjects.filter(name => !focus.includes(name));
  const caption = (name: ObjectName) => objects[name][{ ru: 0, kk: 1, en: 2 }[language]];
  // A book can use every arrangement before the objects exchange sides.
  for (let cycle = 0; ; cycle++) {
    for (const group of [focus, remaining]) {
      for (let round = 0; round < backgrounds.length * (allObjects.length - 1); round++) {
        for (const [i, hero] of group.entries()) {
          const room = backgrounds[(round + i) % backgrounds.length];
          const details = [...focus, ...remaining].filter(name => name !== hero);
          const detail = details[(seed + i + round % backgrounds.length + Math.floor(round / backgrounds.length)) % details.length];
          const reversed = Boolean((cycle + i + round + seed) % 2);
          // A third miniature at a new depth gives even unusually long legacy editions new plates.
          const edition = Math.floor(cycle / 2);
          const extras = edition ? details.filter(name => name !== detail) : [];
          const extra = edition ? extras[(edition - 1) % extras.length] : undefined;
          const accent = extra ? { src: layer(extra), left: 38 + 12 / edition } : undefined;
          const labels = (extra ? [hero, detail, extra] : [hero, detail]).map(caption);
          const list = labels.slice(0, -1).join(", ") + { ru: " и ", kk: " және ", en: " and " }[language] + labels[labels.length - 1];
          const alt = language === "ru" ? `На столе — ${list}.`
            : language === "kk" ? `Оқу үстеліндегі заттар — ${list}.` : `A reading table with ${list}.`;
          const layout = `${room}-${hero}-${detail}-${Number(reversed)}`;
          yield { kind: "table", id: `table-${layout}${extra ? `-${extra}-${edition}` : ""}`,
            backdrop: layer(room), hero: layer(hero), detail: layer(detail), accent, reversed, language, alt };
        }
      }
    }
  }
}

export function readingTables(bookKey: string, title: string, language: Language) {
  const seed = Array.from(bookKey).reduce((value, ch) => (Math.imul(31, value) + ch.charCodeAt(0)) >>> 0, 17);
  const bookTheme = themes.find(theme => theme.cue.test(title)) ?? library;
  const decks = new Map<Theme, Generator<ReadingTable>>();
  const used = new Set<string>();
  return (passage: string): ReadingTable => {
    const theme = themes.find(candidate => candidate.cue.test(passage)) ?? bookTheme;
    let deck = decks.get(theme);
    if (!deck) { deck = arrangements(theme, seed, language); decks.set(theme, deck); }
    let table: ReadingTable;
    do { table = deck.next().value; } while (used.has(table.id));
    used.add(table.id);
    return table;
  };
}
