/**
 * shyraq-memory.mjs — what Shyraq remembers about a child during talks: "about me" facts.
 *
 * The app picks facts out of what the child says (extractFacts), keeps at most MAX_FACTS per
 * profile in localStorage on the device only (src/lib/aboutMe.ts), and sends them with each chat
 * request so Shyraq can say "Как там твой кот Барсик?". The server never stores them; it only
 * re-checks them (cleanFacts) before they join the prompt for that one answer.
 *
 * A fact is { kind, value, say? }:
 *  - kind: name | age | pet | like | today | feeling
 *  - value: the child's own words, short ("кот Барсик", "динозавров", "ходили в парк")
 *  - say: for pet and like, a ready phrase addressed to the child in the right grammar
 *    ("твой кот Барсик", "ты любишь динозавров"), so scripted lines never decline a noun.
 *
 * Child-safe only: nothing the filter stops, no school, street, address or phone, no long digit
 * runs. Pure, covered by test/shyraqTalk.test.mjs.
 */
import { childSafe } from "./shyraq-talk.mjs";

export const MAX_FACTS = 8;
export const FACT_KINDS = ["name", "age", "pet", "like", "today", "feeling"];
/** Kinds where a newer fact replaces the older one; pets and likes add up. */
const SINGLE = new Set(["name", "age", "today", "feeling"]);
const PRIVATE = /(школ|улиц|адрес|телефон|номер|квартир|мектеп|көше|мекенжай|нөмір|school|street|address|phone|number|flat|apartment)/iu;

const fold = text => String(text ?? "").toLowerCase().replace(/ё/gu, "е").replace(/\s+/gu, " ").trim();
const capital = word => word ? word[0].toLocaleUpperCase() + word.slice(1) : word;
/** The first `limit` words of a phrase, without trailing filler. */
const words = (text, limit) => String(text).trim().split(/\s+/u).slice(0, limit).join(" ").replace(/[\s,;:-]+$/u, "");

const RU_AGES = { три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12 };
const KK_AGES = { үш: 3, төрт: 4, бес: 5, алты: 6, жеті: 7, сегіз: 8, тоғыз: 9, он: 10 };
const EN_AGES = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const age = (raw, table) => {
  const n = /^\d+$/u.test(raw) ? Number(raw) : table[raw];
  return n >= 3 && n <= 14 ? String(n) : undefined;
};

/** Russian pets in the nominative with "your" in the right gender and number. */
const RU_PETS = { кот: "твой", кошка: "твоя", котик: "твой", котенок: "твой", собака: "твоя", собачка: "твоя", пес: "твой", щенок: "твой",
  хомяк: "твой", хомячок: "твой", попугай: "твой", попугайчик: "твой", кролик: "твой", черепаха: "твоя", черепашка: "твоя",
  рыбки: "твои", рыбка: "твоя", ежик: "твой", "морская свинка": "твоя" };
/** "Моего кота зовут …": the accusative back to the nominative. */
const RU_PET_ACC = { кота: "кот", кошку: "кошка", собаку: "собака", пса: "пес", щенка: "щенок", хомяка: "хомяк", попугая: "попугай",
  кролика: "кролик", черепаху: "черепаха", котенка: "котенок" };
/** Kazakh "I have …" (1st person possessive) → the pet and "your …" (2nd person). */
const KK_PETS = { мысығым: ["мысық", "мысығың"], итім: ["ит", "итің"], күшігім: ["күшік", "күшігің"], балығым: ["балық", "балығың"],
  балықтарым: ["балықтар", "балықтарың"], қояным: ["қоян", "қояның"], тотықұсым: ["тотықұс", "тотықұсың"], тасбақам: ["тасбақа", "тасбақаң"],
  хомягым: ["хомяк", "хомягың"], мысығымның: ["мысық", "мысығың"], итімнің: ["ит", "итің"], күшігімнің: ["күшік", "күшігің"], қоянымның: ["қоян", "қояның"] };
const EN_PETS = "cat|kitten|dog|puppy|hamster|parrot|rabbit|bunny|turtle|tortoise|goldfish|fish|guinea pig|hedgehog";

/** A name the child said: one word of letters, kept with a capital. */
const nameWord = raw => /^[\p{L}-]{2,20}$/u.test(raw ?? "") ? capital(raw) : undefined;
/** Words that look like a name slot but are not names ("у меня кот дома"). */
const NOT_NAMES = new Set(["и", "а", "но", "у", "в", "на", "с", "дома", "тоже", "есть", "еще", "уже", "там", "тут", "здесь", "сейчас", "давно",
  "он", "она", "они", "очень", "который", "которая", "мой", "моя", "бар", "және", "де", "та", "and", "too", "at", "who", "which"]);
/** A word right after the pet is its name unless it is a small word or an adjective ("кот рыжий"). */
const petName = word => word && !NOT_NAMES.has(word) && !/(ый|ий|ой|ая|яя|ое|ее|ые|ие)$/u.test(word) ? nameWord(word) : undefined;

function extractRu(text) {
  const facts = [];
  const plain = fold(text);
  let m = /(?:меня зовут|мое имя)\s+([\p{L}-]+)/u.exec(plain);
  if (m && !NOT_NAMES.has(m[1])) facts.push({ kind: "name", value: nameWord(m[1]) });
  m = /мне\s+(\d{1,2}|[\p{L}]+)\s+(?:лет|год|года)(?!\p{L})/u.exec(plain);
  if (m && age(m[1], RU_AGES)) facts.push({ kind: "age", value: age(m[1], RU_AGES) });
  const pets = Object.keys(RU_PETS).sort((a, b) => b.length - a.length).join("|");
  m = new RegExp(`у меня (?:есть |живет |дома )?(${pets})(?:\\s+(?:по имени\\s+|его зовут\\s+|ее зовут\\s+|зовут\\s+)?([\\p{L}-]+))?(?!\\p{L})`, "u").exec(plain);
  if (m) {
    const name = petName(m[2]);
    const pet = [m[1], name].filter(Boolean).join(" ");
    facts.push({ kind: "pet", value: pet, say: `${RU_PETS[m[1]]} ${pet}` });
  }
  m = /(?:моего|мою|нашего|нашу)\s+(кота|кошку|собаку|пса|щенка|хомяка|попугая|кролика|черепаху|котенка)\s+зовут\s+([\p{L}-]+)/u.exec(plain);
  if (m) {
    const pet = `${RU_PET_ACC[m[1]]} ${nameWord(m[2])}`;
    facts.push({ kind: "pet", value: pet, say: `${RU_PETS[RU_PET_ACC[m[1]]]} ${pet}` });
  }
  m = /я (?:очень |так )?(люблю|обожаю)\s+([^.,!?]{2,40})/u.exec(plain);
  if (m && !/^(тебя|с тобой|шырак|буксер|bookser)/u.test(m[2])) {
    const value = words(m[2], 4);
    facts.push({ kind: "like", value, say: `ты ${m[1] === "люблю" ? "любишь" : "обожаешь"} ${value}` });
  }
  m = /мне (?:очень |так )?(нравится|нравятся)\s+([^.,!?]{2,40})/u.exec(plain);
  if (m && !/^(с тобой|говорить с тобой|шырак|буксер|bookser)/u.test(m[2])) {
    const value = words(m[2], 4);
    facts.push({ kind: "like", value, say: `тебе ${m[1]} ${value}` });
  }
  m = /(?:мой|моя|мое|мои) любим(?:ый|ая|ое|ые)\s+([^.,!?]{2,40})/u.exec(plain);
  if (m) facts.push({ kind: "like", value: "любимое: " + words(m[1], 4) });
  m = /сегодня\s+((?:я |мы )?[^.!?]{4,50})/u.exec(plain);
  if (m) facts.push({ kind: "today", value: words(m[1], 6) });
  m = /(?:мне|я)\s+(?:очень |так |немного )?(грустно|весело|скучно|страшно|радостно|обидно|плохо|хорошо|рад|рада|устал|устала|грущу|счастлив|счастлива)(?!\p{L})/u.exec(plain);
  if (m) facts.push({ kind: "feeling", value: m[1] });
  return facts;
}

function extractKk(text) {
  const facts = [];
  const plain = fold(text);
  let m = /(?:менің атым|атым)\s+([\p{L}-]+)/u.exec(plain);
  if (m && !NOT_NAMES.has(m[1])) facts.push({ kind: "name", value: nameWord(m[1]) });
  m = /(?:менің жасым\s+(\d{1,2}|[\p{L}]+)|(\d{1,2}|[\p{L}]+)\s+жастамын)/u.exec(plain);
  if (m && age(m[1] ?? m[2], KK_AGES)) facts.push({ kind: "age", value: age(m[1] ?? m[2], KK_AGES) });
  m = /(мысығым|итім|күшігім|балықтарым|балығым|қояным|тотықұсым|тасбақам|хомягым)\s+бар/u.exec(plain);
  if (m) {
    const [pet, yours] = KK_PETS[m[1]];
    facts.push({ kind: "pet", value: pet, say: yours });
  }
  m = /(мысығымның|итімнің|күшігімнің|қоянымның)\s+аты\s+([\p{L}-]+)/u.exec(plain);
  if (m) {
    const [pet, yours] = KK_PETS[m[1]];
    const name = nameWord(m[2]);
    facts.push({ kind: "pet", value: `${pet} ${name}`, say: `${name} атты ${yours}` });
  }
  m = /(?:мен\s+)?([\p{L}]+(?:\s+[\p{L}]+)?)\s+(жақсы көремін|ұнатамын)/u.exec(plain);
  if (m && !/^(мен|сені|сен)$/u.test(m[1])) {
    const value = m[1].replace(/^мен\s+/u, "");
    facts.push({ kind: "like", value, say: `сен ${value} ${m[2] === "ұнатамын" ? "ұнатасың" : "жақсы көресің"}` });
  }
  m = /маған\s+([^.,!?]{2,30}?)\s+ұнайды/u.exec(plain);
  if (m && !/^(сен|сенімен)/u.test(m[1])) facts.push({ kind: "like", value: words(m[1], 3), say: `саған ${words(m[1], 3)} ұнайды` });
  m = /(?:менің )?сүйікті\s+([^.,!?]{2,40})/u.exec(plain);
  if (m) facts.push({ kind: "like", value: "сүйікті " + words(m[1], 4) });
  m = /бүгін\s+([^.!?]{4,50})/u.exec(plain);
  if (m) facts.push({ kind: "today", value: words(m[1], 6) });
  m = /(көңілдімін|көңілім жоқ|мұңдымын|шаршадым|қуаныштымын|қорқамын|жалықтым|жақсымын|ренжідім)/u.exec(plain);
  if (m) facts.push({ kind: "feeling", value: m[1] });
  return facts;
}

function extractEn(text) {
  const facts = [];
  const plain = fold(text);
  let m = /(?:my name is|my name's|call me)\s+([\p{L}-]+)/u.exec(plain);
  if (m && !NOT_NAMES.has(m[1])) facts.push({ kind: "name", value: nameWord(m[1]) });
  m = /(?:i'?m|i am)\s+(\d{1,2}|[a-z]+)(?:\s+years?\s+old)?(?!\p{L})/u.exec(plain);
  if (m && age(m[1], EN_AGES)) facts.push({ kind: "age", value: age(m[1], EN_AGES) });
  m = new RegExp(`i (?:have|'ve got|have got) (?:a |an |two |three |some )?(${EN_PETS})s?(?:\\s+(?:called|named)\\s+([\\p{L}-]+))?`, "u").exec(plain);
  if (m) {
    const pet = [m[1], m[2] ? nameWord(m[2]) : undefined].filter(Boolean).join(" ");
    facts.push({ kind: "pet", value: pet, say: `your ${pet}` });
  }
  m = new RegExp(`my (${EN_PETS})(?:'s name is| is called| is named)\\s+([\\p{L}-]+)`, "u").exec(plain);
  if (m) facts.push({ kind: "pet", value: `${m[1]} ${nameWord(m[2])}`, say: `your ${m[1]} ${nameWord(m[2])}` });
  m = /i (?:really )?(love|like|adore)\s+([^.,!?]{2,40})/u.exec(plain);
  if (m && !/^(you|talking to you|shyraq)/u.test(m[2])) {
    const value = words(m[2], 4);
    facts.push({ kind: "like", value, say: `you ${m[1]} ${value}` });
  }
  m = /my favou?rite\s+([^.,!?]{2,40})/u.exec(plain);
  if (m) facts.push({ kind: "like", value: "favourite " + words(m[1], 4) });
  m = /today\s+((?:i |we )?[^.!?]{4,50})/u.exec(plain);
  if (m) facts.push({ kind: "today", value: words(m[1], 6) });
  m = /(?:i'?m|i am|i feel)\s+(?:so |very |really |a bit )?(sad|happy|bored|scared|tired|excited|angry|great|good|upset)(?!\p{L})/u.exec(plain);
  if (m) facts.push({ kind: "feeling", value: m[1] });
  return facts;
}

const EXTRACT = { ru: extractRu, kk: extractKk, en: extractEn };

/** Is this fact fit to keep and to send: a known kind, short, child-safe, nothing private. */
export function factIsSafe(fact) {
  if (!fact || !FACT_KINDS.includes(fact.kind) || typeof fact.value !== "string") return false;
  const all = [fact.value, fact.say ?? ""].join(" ");
  if (!fact.value.trim() || fact.value.length > 60 || (fact.say ?? "").length > 80 || /\p{Cc}/u.test(all)) return false;
  if (PRIVATE.test(all) || /(?<!\p{L})(ул|пр|д|кв)\.(?!\p{L})/u.test(all) || /[@<>{}[\]]/u.test(all)) return false;
  // A name is one word, an age a number; nothing else carries digits (no house numbers, no phones).
  if (fact.kind === "name" && !/^[\p{L}-]{2,20}$/u.test(fact.value)) return false;
  if (fact.kind === "age" ? !/^\d{1,2}$/u.test(fact.value) : /\d/u.test(all)) return false;
  return childSafe(all);
}

/** Facts the child states in one turn, in the turn's language; [] when nothing fits. */
export function extractFacts(text, language) {
  const extract = EXTRACT[language];
  if (!extract || typeof text !== "string" || text.length > 400) return [];
  return extract(text).filter(fact => fact.value && factIsSafe(fact));
}

const sameFact = (a, b) => a.kind === b.kind && (SINGLE.has(a.kind) || fold(a.value) === fold(b.value) ||
  (a.kind === "pet" && fold(a.value).split(" ")[0] === fold(b.value).split(" ")[0]));

/**
 * The remembered facts with `added` merged in, newest last, at most `cap`. A newer name, age,
 * day or feeling replaces the older one; the same pet with its name now known replaces the
 * nameless one. Past the cap the oldest fact goes first, the name last.
 */
export function mergeFacts(facts, added, cap = MAX_FACTS) {
  let out = (Array.isArray(facts) ? facts : []).filter(factIsSafe);
  for (const fact of Array.isArray(added) ? added : []) {
    if (!factIsSafe(fact)) continue;
    out = out.filter(old => !sameFact(old, fact));
    out.push({ kind: fact.kind, value: fact.value, ...(fact.say ? { say: fact.say } : {}) });
  }
  while (out.length > cap) {
    const drop = out.findIndex(fact => fact.kind !== "name");
    out.splice(drop >= 0 ? drop : 0, 1);
  }
  return out;
}

/** Facts from a request: re-checked, capped, nothing else kept. */
export function cleanFacts(facts) {
  return mergeFacts([], Array.isArray(facts) ? facts.slice(-MAX_FACTS * 2) : []);
}

/** Facts as lines for the model's context ("pet: кот Барсик"). */
export function factLines(facts) {
  // A child's name never leaves our server: it stays on the device for scripted replies only.
  return cleanFacts(facts).filter(fact => fact.kind !== "name").map(fact => `${fact.kind === "like" ? "likes" : fact.kind === "feeling" ? "feels" : fact.kind}: ${fact.value}`);
}
