import { bruno, type StoryArt } from "./storyArt";
import type { Language } from "./types";

const plates = import.meta.glob<string>("../assets/reading-pages/*.webp", { eager: true, import: "default" });

function sequence(name: string, language: Language, descriptions: string[]): StoryArt[] {
  return descriptions.map((alt, index) => {
    const id = `${name}-${index + 1}`;
    const page = plates[`../assets/reading-pages/${id}.webp`];
    return { id, page, cover: page, language, kind: "scene", alt };
  });
}

export const storySequences: Record<string, StoryArt[]> = {
  "en:the bear who loved books": bruno,
  "ru:колобок": sequence("kolobok", "ru", [
    "Бабушка ставит румяного Колобка на окно.",
    "Колобок скатился с крыльца на лесную тропинку.",
    "Заяц слушает песенку Колобка среди ромашек.",
    "Серый волк встретил Колобка в сосновом лесу.",
    "Медведь наклонился к Колобку у поваленного дерева.",
    "Колобок сидит на кончике лисьего носа.",
  ]),
  "ru:теремок": sequence("teremok", "ru", [
    "Мышка нашла теремок в поле.",
    "Лягушка знакомится с мышкой у окошка.",
    "Заяц, лиса и волк собираются у теремка.",
    "Большой медведь забрался на маленькую крышу.",
    "Звери вместе строят новый теремок.",
  ]),
  "ru:маша и медведь": sequence("masha", "ru", [
    "Маша с корзинкой собирает ягоды в лесу.",
    "Маша встречает медведя у избушки.",
    "Маша прячется в короб с пирожками.",
    "Медведь несёт короб мимо лесного пенька.",
    "Дедушка и бабушка встречают Машу дома.",
  ]),
  "ru:репка": sequence("turnip", "ru", [
    "Дед тянет огромную репку за зелёную ботву.",
    "Бабушка взялась за деда и помогает тянуть.",
    "Внучка присоединяется к бабушке.",
    "Жучка помогает внучке в огороде.",
    "За Жучку взялась рыжая кошка.",
    "Мышка помогла, и вся семья вытащила репку.",
  ]),
  "en:stars and rockets": sequence("rocket", "en", [
    "Nia looks out of her bedroom window at the stars.",
    "A little rocket lands among the garden flowers.",
    "Nia looks through the porthole as the rocket passes the moon.",
    "Glowing stars dance around Nia’s little rocket.",
    "The rocket brings Nia back to the garden at sunrise.",
    "Nia waves from her window under the night sky.",
  ]),
  "en:dragon's reading quest": sequence("ember", "en", [
    "Ember puzzles over an enormous spellbook.",
    "A wise owl offers Ember a small red book.",
    "Golden light rises from the pages as Ember reads.",
    "Ember practises reading at a sunlit desk.",
    "Ember opens a large spellbook beside the little red book.",
    "Young dragons gather around Ember for a reading lesson.",
  ]),
  "en:friends under the sea": sequence("undersea", "en", [
    "Coral, a little orange fish, explores the reef alone.",
    "Coral helps a red crab out from under a rock.",
    "Coral and Pinch guide a small turtle through the kelp.",
    "The three friends discover a pearl in an underwater cave.",
    "The reef animals gather around the three friends.",
    "Coral, Pinch and Shelly rest together among the anemones.",
  ]),
  "en:bunny's big adventure": sequence("benny", "en", [
    "Benny gazes at the distant hills from his burrow.",
    "Benny leaps across a stream in a meadow of daisies.",
    "Benny meets an old tortoise at the top of a hill.",
    "Benny watches the frogs by a hollow log and a pond.",
    "The tortoise shows Benny the way home at sunset.",
    "Benny sleeps beneath a quilt in his burrow.",
  ]),
  "kk:ер төстік": sequence("ertostik", "kk", [
    "Ер Төстік отбасымен киіз үйдің алдында тұр.",
    "Ер Төстік ағаларын іздеп, атпен өзеннен өтеді.",
    "Ер Төстік жер астындағы үңгірде сиқырлы аттарды көреді.",
    "Ер Төстік қақпаның жанында ағаш жұмбақты шешеді.",
    "Ер Төстік ағаларымен бірге отбасына оралды.",
    "Домбырашы балаларға Ер Төстік туралы әңгімелеп отыр.",
  ]),
  "kk:алдар көсе": sequence("aldar", "kk", [
    "Алдар Көсе ауыл адамдарына әңгіме айтып отыр.",
    "Қарлы далада Алдар Көсе тон киген саудагерді кездестіреді.",
    "Алдар Көсе шапанының тесігін көрсетеді.",
    "Алдар Көсе мен саудагер киімдерін айырбастайды.",
    "Алдар Көсе жылы тон киіп, жолға шығады.",
    "Ауыл адамдары от басында Алдардың әңгімесін тыңдайды.",
  ]),
  "kk:қоян мен түлкі": sequence("foxhare", "kk", [
    "Ақтөс достарымен орман ішінде жүр.",
    "Түлкі Ақтөске сәбіз өскен бақшаны көрсетеді.",
    "Түлкі бақшаға кіреді, ал Ақтөс сыртта қалады.",
    "Түлкі иттен қашып барады, Ақтөс тасадан қарап тұр.",
    "Ақтөс пен түлкі орман шетінде сөйлеседі.",
    "Күн батарда қоян мен түлкі екі бөлек соқпақпен кетеді.",
  ]),
  "kk:алтын балық": sequence("goldfish", "kk", [
    "Балықшы көлден алтын балық түскен торын тартады.",
    "Шал алтын балықты суға жібереді.",
    "Шал үйге оралып, кемпіріне балық туралы айтады.",
    "Ағаш үстелдің үстінде жаңа піскен нан тұр.",
    "Алтын балық толқынның астына сүңгіп барады.",
    "Шал мен кемпір ескі үйлерінде бірге отыр.",
  ]),
  "kk:ақылды қыз": sequence("aisulu", "kk", [
    "Айсұлу киіз үйдің алдында кітап оқып отыр.",
    "Ауылға келген хан жұртқа жұмбақ айтады.",
    "Айсұлу жеңіл көрпе жамылып, наннан дәм татады.",
    "Айсұлу хан алдында жұмбақтың шешімін айтады.",
    "Айсұлу ауыл үлкендеріне шешім қабылдауға көмектеседі.",
    "Балалар далада Айсұлудың қасына жиналып отыр.",
  ]),
};
