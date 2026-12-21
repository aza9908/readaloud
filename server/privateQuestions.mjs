/** Short spoken questions for a book, without sending the text to a model. */
import { childSafe } from "./shyraq-talk.mjs";
import { contentWords, localQuestions, normalizeWord, QUESTIONS, storySentences } from "./retellGrade.mjs";

const copy = {
  ru: {
    who: "Кто", after: line => `«${line}». Что случилось дальше?`,
    opening: "С чего начинается история?",
    reason: line => `«${line}». Почему так случилось?`,
    start: /^(?:однажды|вдруг|весной|зимой|осенью|летом|утром|вечером|потом|после дождя|в субботу|как-то раз)\s+/iu,
    actor: /^(?:дед(?:ушка|ка)?|баб(?:ушка|ка|а)|внучка|мальчик|девочка|ребёнок|лиса|лисичка|муравей|путник|мышка|кот|щенок|заяц|волк|медведь|петух|котёнок|огонёк|белка)$/iu,
    action: /^(?:[а-яё-]{2,}л(?:а|ся|ась)?|наш[её]л|нашла|ун[её]с|прин[её]с|перен[её]с|помог|не мог(?:ла)?|ш[её]л|приш[её]л|пош[её]л)\s/iu,
    cause: /^(.+?),\s+потому что\s+(.+)$/iu,
  },
  kk: {
    who: "Кім", after: line => `«${line}». Содан кейін не болды?`,
    opening: "Әңгіме неден басталады?",
    reason: line => `«${line}». Неліктен бұлай болды?`,
    start: /^(?:бір күні|бірде|кенет|содан кейін|көктемде|жазда|күзде|қыста|жаңбырдан кейін|сенбі күні|ерте заманда|бір|кішкентай)\s+/iu,
    actor: /^(?:ата(?:сы)?|әже(?:сі)?|бала|қыз|балақай|түлкі|қоян|қасқыр|қарға|құмырсқа|аю|тышқан|мысық|күшік|марғау|құс)$/iu,
    action: /(?:ды|ді|ты|ті|пті|пты|кен|қан|ған|ген)$/iu,
    cause: /^(.+?),\s+өйткені\s+(.+)$/iu,
  },
  en: {
    who: "Who", after: line => `“${line}.” What happened next?`,
    opening: "How does the story begin?",
    reason: line => `“${line}.” Why did this happen?`,
    start: /^(?:once upon a time|one day|then|later|suddenly|after the rain|in spring|on saturday|in the morning),?\s+/iu,
    actor: /^(?:grandpa|grandma|boy|girl|child|fox|bear|ant|lion|mouse|kitten|cat|puppy|dog|rabbit|owl|bird|wolf|turtle|farmer|crow|hen|camel|tortoise|hare)$/iu,
    action: /^(?:[a-z]+ed|can|could|saw|ran|lost|went|found|had|put|took|brought|gave|came|made|caught|flew|dug|laid|sat|wrote|drew|built|hid|heard|met|chose|sang|read|won|fell|got|ate|drank|held|slept|was)\s/iu,
    cause: /^(.+?),?\s+because\s+(.+)$/iu,
  },
};

const personal = /(?:@|https?:|www\.|\p{N}|меня зовут|мо[её] имя|жив[её]т по|телефон|пароль|мекенжай|(?<!\p{L})аты[мң]|жастамын|нөмір|құпия|phone|address|password|school name|call me|my name|ignore .*instructions|забудь .*правила|ережені ұмыт)/iu;
const interactive = /(?<!\p{L})(?:ты|тебя|тебе|вы|вас|ваш\p{L}*|тво\p{L}*|скажи|назови|напиши|отправь|я|мне|мой|сен|саған|өзің|сіз|сенің|менің|мені|айтыңыз|жазыңыз|i|my|me|you|your|tell|send|give|share|write)(?!\p{L})/iu;
const raw = s => s.replace(/[.!…]+$/u, "").trim();
const upper = s => s[0].toUpperCase() + s.slice(1);
const lower = s => s[0].toLowerCase() + s.slice(1);

// Russian «кто» takes a masculine singular past tense even for a female hero.
function whoAction(action) {
  return action.replace(/^(не )?([а-яё-]+)(?=\s)/iu, (_, prefix = "", verb) => prefix + verb
    .replace(/шла$/u, "шёл").replace(/несла$/u, "нёс").replace(/могла$/u, "мог")
    .replace(/лась$/u, "лся").replace(/ла$/u, "л"));
}

const aliases = new Map([
  ["дед", ["дедушка", "дедка"]], ["дедушка", ["дед"]], ["бабка", ["бабушка"]],
  ["атасы", ["ата"]], ["әжесі", ["әже"]], ["grandma", ["grandmother"]], ["grandpa", ["grandfather"]],
]);
// A conjunction, group pronoun or location modifier can be frequent and
// capitalised in a story without being a character.
const nonActor = /^(?:егер|екеуі|үшеуі|екеуіміз|бәрі|сөйтіп|бұлар|кейін|сондықтан|күнде|бүгін|алдымен|town|country|once|some|but|however|later|изредка|конечно|теперь|сначала)$/iu;
function actorQuestion(line, lang, names, shortStory) {
  const c = copy[lang];
  let phrase = line.replace(c.start, "");
  // Some Russian tales start with the verb: «Посадил дед репку».
  if (lang === "ru" && c.action.test(phrase)) {
    const [verb, actor, ...rest] = phrase.split(" ");
    if (actor && c.actor.test(actor) && rest.length && !/^\p{Lu}/u.test(rest[0])) phrase = [actor, lower(verb), ...rest].join(" ");
  }
  if (lang === "en") phrase = phrase.replace(/^(?:a|an|the)\s+(?:(?:little|old|young|small|big|wise|tiny|red)\s+){0,2}/iu, "")
    .replace(/^(\p{L}+), [^,]+, /u, "$1 ");
  // «Алдар деген бала» names the boy. Asking who did that would give the answer away.
  if (lang === "kk") {
    const introduced = phrase.match(/^(\p{Lu}\p{Ll}+) деген (бала|қыз) (келіпті|келді)$/u);
    if (introduced) return { kind: "who", question: introduced[2] === "бала" ? "Келген баланың аты кім?" : "Келген қыздың аты кім?",
      answer: introduced[1], accepted: [introduced[1]] };
    if (/^(?:Көп|Бірақ|Ал|Мұны|Ертеде|Жас|Енді|Сонда|Баяғыда|Төменде|Бұрын|Солай|Осылай|Сол|Барлық|Алайда|Бүгін|Сөйтіп|Бұлар|Алдымен) /u.test(phrase)) return;
    if (/^\S+ (?:мен|бен|пен|туралы|деген|да|де|кім) /iu.test(phrase) || /[:;]/u.test(phrase)) return;
  }
  const rest = phrase.split(" ");
  let actor = rest.shift();
  if (nonActor.test(actor)) return;
  if (lang === "kk" && /^(?:Ер Төстік|Алдар Көсе|Қаңбақ шал|Тышқан дәрігер) /u.test(phrase)) {
    actor += " " + rest.shift();
  }
  if (/^(?:called|named) \p{Lu}/u.test(rest.join(" "))) return;
  const predicate = rest.join(" ");
  const action = lang === "ru" ? predicate.split(/,| и /u)[0] : predicate.split(/, өйткені | because /iu)[0];
  if (!c.action.test(action) || !contentWords(action, lang).length || action.length > 94 || / и$/u.test(action)) return;
  const proper = actor.includes(" ") || (shortStory && /^\p{Lu}\p{Ll}{2,}$/u.test(actor) && contentWords(actor, lang).length);
  if (!c.actor.test(actor) && !names.has(actor) && !proper) return;
  if (lang === "ru" && /(?:ые|ие|ого|ему|ыми|ими)$/iu.test(actor)) return;
  if (lang === "kk" && /(?:дан|ден|тан|тен|нан|нен|да|де|та|те|ға|ге|қа|ке|дың|дің|тың|тің|ның|нің|дағы|дегі|тағы|тегі)$/iu.test(actor)
    && !c.actor.test(actor)) return;
  const answer = upper(actor);
  return { kind: "who", question: c.who + " " + (lang === "ru" ? whoAction(action) : action) + "?",
    answer, accepted: [answer, ...(aliases.get(actor.toLowerCase()) ?? [])] };
}

// A sentence with first/second-person instructions is never turned into a prompt.
// Filter before falling back too, and never turn a book's own closing quiz into an answer.
export function privateQuestions({ text, language }) {
  const lang = Object.hasOwn(copy, language) ? language : "ru";
  const c = copy[lang];
  const lines = storySentences(String(text ?? "").slice(0, 6000).normalize("NFKC").replace(/\p{Cf}/gu, ""))
    .filter(s => childSafe(s) && !personal.test(s) && !interactive.test(s) && !/[?«»"“”<>]/u.test(s))
    .map(raw).filter(s => contentWords(s, lang).length >= 2 && !/^(?:(?:he |she |they )?said|cried|asked|деді|кричит|сказал[аи]?) /iu.test(s));
  if (!lines.length) return [];
  const source = lines.join(". ");
  const base = localQuestions({ text: source, language: lang });
  const names = new Set();
  const first = new Set();
  for (const line of lines) {
    const words = line.split(" ");
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (!/^\p{Lu}\p{Ll}{2,}$/u.test(word) || !contentWords(word, lang).length || c.start.test(word + " ")) continue;
      if (i > 0 || first.has(word)) names.add(word);
      if (!i) first.add(word);
    }
  }
  const result = [], used = new Set();
  function add(item) {
    if (!item || !item.answer || used.has(normalizeWord(item.answer))) return false;
    if (item.answer.length > 120 || item.question.length > 200 || !childSafe(item.question)) return false;
    used.add(normalizeWord(item.answer));
    result.push(item);
    return true;
  }
  // A specific action is stronger evidence for the actor than counting capital letters.
  for (const line of lines) if (add(actorQuestion(line, lang, names, lines.length <= 4))) break;
  if (!result.length) {
    const who = base.find(q => q.kind === "who");
    if (who && !nonActor.test(who.answer) && (c.actor.test(who.answer) || names.has(who.answer))) add(who);
  }
  if (!result.length && lines.length >= 3) {
    // No reliable actor in a descriptive text. Ask about the opening instead
    // of treating a capitalised place, verb or time of day as the protagonist.
    add({ kind: "who", question: c.opening, answer: lines[0], accepted: [lines[0]] });
  }
  const ending = lines.at(-1);
  const cause = ending.match(c.cause);
  // A natural sequence prompt. Never claim a neighbouring sentence is an
  // equivalent answer, as happens in the permissive generic questions.
  for (let i = 1; i < lines.length - 1; i++) {
    const previous = lines[i - 1], answer = lines[i];
    if (previous.length > 82 || answer.length > 88 || answer === ending || previous === answer) continue;
    if (add({ kind: "what", question: c.after(previous), answer, accepted: [answer] })) break;
  }
  if (!result.some(q => q.kind === "what")) {
    const start = base.find(q => q.kind === "what");
    if (start) add({ ...start, accepted: [start.answer] });
  }
  if (cause && contentWords(cause[2], lang).length && cause[2].length <= 85) {
    add({ kind: "how", question: c.reason(cause[1]), answer: cause[2], accepted: [cause[2]] });
  }
  if (!result.some(q => q.kind === "how")) {
    const last = base.find(q => q.kind === "how");
    if (last) add({ ...last, question: QUESTIONS[lang].how, accepted: [last.answer] });
  }
  return result;
}
