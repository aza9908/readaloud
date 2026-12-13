import caughtGoldfish from "../assets/reading-pages/goldfish-1.webp";
import type { Language } from "./types";
import type { StoryArt } from "./storyArt";

const images = import.meta.glob<string>("../assets/passage-plates/motif-*.webp", { eager: true, import: "default" });
type Subject = [string, RegExp, string, string, string];
// These are isolated subjects. A passage must name the thing that will be pictured.
const subjects: Subject[] = [
  ["badger", /^(?:барсук|барсуч|борсық|борсығ|badgers?$)/u, "Барсук с чёрно-белыми полосами", "Борсық", "A badger"],
  ["squirrel", /^(?:белк[а-яё]*$|белоч|тиін|squirrels?$)/u, "Рыжая белка", "Тиін", "A red squirrel"],
  ["hare", /^(?:заяц$|зайц|зайч|қоян|rabbits?$|bunn(?:y|ies)$|hares?$)/u, "Длинноухий заяц", "Ұзын құлақты қоян", "A long-eared hare"],
  ["owl", /^(?:сов[ауыое]$|совён|сова$|үкі|owls?$)/u, "Сова", "Үкі", "An owl"],
  ["tortoise", /^(?:черепах|тасбақа|tortoises?$)/u, "Сухопутная черепаха", "Тасбақа", "A tortoise"],
  ["hedgehog", /^(?:[её]ж(?:ик|онок|иха|а$|у$|ом$|и$)|[её]ж$|кірпі|hedgehogs?$)/u, "Ёж", "Кірпі", "A hedgehog"],
  ["telescope", /^(?:телескоп|телескө|telescopes?$)/u, "Телескоп", "Телескоп", "A telescope"],
  ["rocket", /^(?:ракет(?:а|ы|е|у|ой|ою|ами|ам|ах)?$|зымыран|rockets?$|spaceships?$)/u, "Ракета", "Зымыран", "A rocket"],
  ["horse", /^(?:лошад|конь$|коня$|конём$|конем$|жылқы|тұлпар|horses?$|stallions?$)/u, "Лошадь", "Жылқы", "A horse"],
  ["brushes", /^(?:кисточк|қылқалам|paintbrush(?:es)?$)/u, "Художественные кисти", "Қылқаламдар", "Paintbrushes"],
  ["dragon", /^(?:дракон|айдаһар|dragons?$)/u, "Дракон", "Айдаһар", "A dragon"],
  ["sailboat", /^(?:парусник|желкенді|sailboats?$)/u, "Парусная лодка", "Желкенді қайық", "A sailboat"],
  ["astronaut", /^(?:космонавт|ғарышкер|astronauts?$)/u, "Космонавт", "Ғарышкер", "An astronaut"],
  ["lamb", /^(?:ягн(?:[её]н|ят)|бараш|қозы|lambs?$)/u, "Ягнёнок", "Қозы", "A lamb"],
  ["tower", /^(?:башн|мұнара|towers?$)/u, "Башня", "Мұнара", "A tower"],
  ["football", /^(?:футбол(?:а|у|ом|е|ьный|ьного|ьным|ьному)?$|football$|soccer$)/u, "Футбольный мяч", "Футбол добы", "A football"],
  ["book", /^(?:книг[ауеи]$|книг(?:ой|ами|ах)$|кітап|books?$)/u, "Раскрытая книга", "Ашық кітап", "An open book"],
];

const berryLabel = { ru: "Полная корзинка ягод", kk: "Жидекке толы себет", en: "A basket full of berries" };

export function subjectLabel(id: string, language: Language): string | undefined {
  if (id === "motif-berries") return berryLabel[language];
  const entry = subjects.find(([name]) => id === "motif-" + name);
  if (!entry) return;
  const [, , ru, kk, en] = entry;
  return { ru, kk, en }[language];
}

export function subjectPicture(normalized: string, language: Language, seen: Set<string>): StoryArt | undefined {
  if (!seen.has("goldfish-1") && /(?:золотую рыбку|алтын балық|golden fish)/u.test(normalized) &&
      /(?:забросил сеть|торын тарт|cast (?:his|a) net)/u.test(normalized)) {
    return { id: "goldfish-1", kind: "scene", language, page: caughtGoldfish, cover: caughtGoldfish,
      alt: { ru: "Рыбак вытаскивает сеть с золотой рыбкой", kk: "Балықшы алтын балық түскен торын тартады",
        en: "A fisherman draws in a net containing a golden fish" }[language] };
  }
  const fullBasket = /(?:полная корзин(?:а|ка) ягод|полную корзин(?:у|ку) ягод|basket full of berries|full basket of berries|жидекке толы себет)/u.test(normalized);
  if (fullBasket && !seen.has("motif-berries")) {
    const image = images["../assets/passage-plates/motif-berries.webp"];
    return { id: "motif-berries", kind: "scene", language, page: image, cover: image,
      alt: berryLabel[language] };
  }
  const tokens = normalized.split(" ");
  for (const token of tokens) {
    const found = subjects.find(([name, match]) => !seen.has("motif-" + name) && match.test(token));
    if (!found) continue;
    const [name, , ru, kk, en] = found;
    const id = "motif-" + name;
    const image = images["../assets/passage-plates/" + id + ".webp"];
    if (image) return { id, kind: "scene", language, alt: { ru, kk, en }[language], cover: image, page: image };
  }
}
