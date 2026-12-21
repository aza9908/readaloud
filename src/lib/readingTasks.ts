import { childSafe } from "../../server/shyraq-talk.mjs";
import { readingPair } from "./readingPairs";
import { passagesFor, readingPlan, validItem, type Slot } from "../../server/readingPlan.mjs";
import { contentWords as foldedWords, normalizeWord, storySentences, type StoryQuestion } from "../../server/retellGrade.mjs";
import type { Language } from "./types";
import type { GlossaryEntry } from "./glossary";

export type StoryTask = StoryQuestion & Slot & {
  evidence: string; choices: string[]; otherText?: string; passageText?: string;
  pictures?: Record<string, string>;
};
export type StoryInput = { language: Language; guideLanguage: Language; title: string; text: string; age: number };
export type Scene = { src: string; label: string; passage: string };

const copy = {
  ru: {
    opening: "Какая строчка встречается раньше остальных?", detail: "Вставь слово из текста.", person: "Каким словом автор дополнил эту строчку?",
    ending: "Какая строчка ближе к концу?", cause: "Что в книге идёт сразу после этих слов?",
    synonym: "Какое слово близко по смыслу к", antonym: "Какое слово противоположно по смыслу слову",
    meaning: "Что здесь означает многозначное слово", after: "Что в тексте идёт перед этой строчкой?",
    context: "Чем в книге заканчивается эта фраза?", main: "Какие слова помогут пересказать и начало, и конец этой истории?",
    idea: "Какую мысль подсказывает эта история?", glossary: "Какое слово из первого текста помогает понять вторая запись?",
    compare: "Какое слово встречается в обоих отрывках?", change: "Какая строчка связывает эти два фрагмента?",
    title: "Что помогает понять заголовок «%»?", heading: ["О чём пойдёт речь", "Сколько времени займёт чтение", "На какой странице развязка"],
    picture: "Что помогает представить рисунок к этому эпизоду?", scene: ["Как выглядит описанная сцена", "Сколько страниц в книге", "Кто напечатал книгу"],
    word: "Какая подпись к рисунку точнее передаст эту сцену?", sound: "Как вслух прочитать эту фразу?",
    tone: ["Задать вопрос", "Воскликнуть", "Сделать спокойную паузу в конце"],
    away: ["Маяк и подводная лодка", "Космодром и ракета", "Стадион и медаль", "Перрон и тепловоз"],
    extra: ["стадион", "планетарий", "тротуар"], pair: " и ",
  },
  kk: {
    opening: "Қай сөйлем мәтінде ертерек кездеседі?", detail: "Мәтіндегі сөзді орнына қой.", person: "Автор бұл сөйлемде қай сөзді қолданды?",
    ending: "Қай сөйлем мәтіннің соңына жақын?", cause: "Осы сөздерден кейін бірден не айтылады?",
    synonym: "Мағынасы жақын сөзді тап", antonym: "Мағынасы қарама-қарсы сөзді тап",
    meaning: "Мысалдағы сөздің мағынасын тап", after: "Осы сөйлемнің алдында не айтылған?",
    context: "Сөйлем қалай аяқталады?", main: "Оқиғаның басы мен соңын айтып беруге қай сөздер көмектеседі?",
    idea: "Бұл оқиға қандай ой салады?", glossary: "Екінші мәтін бірінші үзіндідегі қай сөзді түсіндіреді?",
    compare: "Екі үзіндіге де ортақ сөз қайсы?", change: "Осы екі үзіндінің арасында қай сөйлем бар?",
    title: "«%» деген атаудан нені білуге болады?", heading: ["Мәтіннің не туралы екенін", "Оқуға қанша уақыт кететінін", "Оқиға қай бетте аяқталатынын"],
    picture: "Сурет нені елестетуге көмектеседі?", scene: ["Оқиғаның қалай өткенін", "Кітапта неше бет барын", "Кітапты кім басып шығарғанын"],
    word: "Осы көріністің суретіне қай сөйлем сәйкес келеді?", sound: "Бұл сөйлемді қалай оқыған дұрыс?",
    tone: ["Сұраулы үнмен", "Лепті үнмен", "Соңында жай кідіріс жасап"],
    away: ["Маяк пен сүңгуір қайық", "Ғарыш айлағы мен зымыран", "Стадион мен медаль", "Бекет пен пойыз"],
    extra: ["стадион", "зымыран", "велосипед"], pair: " және ",
  },
  en: {
    opening: "Which line comes first?", detail: "Fill in the missing word from the text.", person: "Which word did the author use here?",
    ending: "Which line comes closest to the ending?", cause: "What comes right after these words?",
    synonym: "Which word is closest in meaning to", antonym: "Which word means the opposite of",
    meaning: "What does this word mean in the example?", after: "What comes just before this line?",
    context: "How does this sentence end?", main: "Which words help you retell both the beginning and the ending?",
    idea: "What idea does this story suggest?", glossary: "Which word in the first text does the second text explain?",
    compare: "Which word appears in both passages?", change: "Which line connects these two excerpts?",
    title: "What does the title “%” help us understand?", heading: ["What the text is about", "How long it takes to read", "Which page has the ending"],
    picture: "What does a picture of this part help us imagine?", scene: ["What the scene looks like", "How many pages the book has", "Who printed the book"],
    word: "Which caption best matches this scene?", sound: "How would you read this sentence aloud?",
    tone: ["Ask a question", "Make an exclamation", "Pause calmly at the end"],
    away: ["A lighthouse and a submarine", "A spaceport and a rocket", "A stadium and a medal", "A platform and a locomotive"],
    extra: ["stadium", "spaceport", "pavement"], pair: " and ",
  },
};

// Only use word pairs matching an actual token in the passage. No generated
// "synonyms" guessed from spelling. More words come from the book's own glossary.
const pairs = {
  ru: ["маленький|крошечный|большой", "маленькая|крошечная|большая", "большой|огромный|маленький", "быстро|скоро|медленно",
    "вместе|сообща|порознь", "выросла|подросла|уменьшилась", "узким|нешироким|широким",
    "светлая|яркая|тёмная", "крепко|прочно|слабо", "торопился|спешил|медлил", "рано|спозаранку|поздно",
    "устал|утомился|отдохнул", "сильнее|мощнее|слабее", "мудро|разумно|глупо", "больной|нездоровый|здоровый",
    "долго|длительно|недолго", "старый|древний|новый", "тихо|негромко|громко",
    "обрадовался|развеселился|огорчился", "хорошо|отлично|плохо", "много|немало|мало", "плачет|рыдает|смеётся", "высоко|вверху|низко"],
  kk: ["үлкен|зор|кішкентай", "кішкентай|шағын|үлкен", "алыс|қашық|жақын", "тез|жылдам|баяу", "жақсы|тәуір|жаман",
    "алыстан|қашықтан|жақыннан", "қиын|күрделі|оңай", "тату|дос|араз", "дос|жолдас|жау",
    "ұзақ|көп уақыт|қысқа", "қуанды|шаттанды|ренжіді", "әдемі|сұлу|ұсқынсыз", "көп|мол|аз", "биік|жоғары|аласа", "ақырын|баяу|тез"],
  en: ["little|small|large", "small|tiny|big", "big|large|small", "happy|glad|sad", "quickly|rapidly|slowly", "fast|quick|slow",
    "before|earlier than|after", "hot|very warm|cold", "stronger|more powerful|weaker", "uninhabited|deserted|populated",
    "brave|bold|afraid", "long|lengthy|short", "quiet|silent|loud", "far|distant|near", "beautiful|pretty|ugly"],
};
// Use an exact story token in a second context. The original and the
// dictionary example are displayed separately, even when meanings overlap.
const senses = {
  ru: [
    "стоит|Билет стоит сто тенге.|Имеет цену|Находится на месте", "выросла|Цена выросла вдвое.|Увеличилась|Стала взрослой",
    "старик|Наш пароход уже старик.|Вещь, которая служит давно|Пожилой человек", "пошла|Игра пошла по новым правилам.|Стала проходить|Зашагала",
    "шёл|Шёл дождь.|Выпадали осадки|Кто-то шагал", "горлышком|Она взяла вазу с узким горлышком.|Верхняя часть сосуда|Часть шеи",
    "светлая|У неё светлая голова.|Умная|Хорошо освещённая", "пустым|Разговор оказался пустым.|Бессодержательным|Ничем не заполненным",
    "горлышко|У бутылки узкое горлышко.|Верх бутылки|Часть шеи", "поднял|Он поднял важный вопрос.|Предложил обсудить|Взял с пола",
    "золотой|У брата золотой характер.|Прекрасный|Сделанный из золота", "путь|Чтение открывает путь к знаниям.|Способ достичь цели|Дорога между сёлами",
    "говорит|Эта находка говорит о прошлом города.|Свидетельствует|Произносит вслух", "зубы|У пилы острые зубы.|Выступы на лезвии|Часть челюсти",
    "рога|На небе блестели рога месяца.|Острые концы полумесяца|Выросты на голове животного",
    "ключ|Ключ забил из-под земли.|Родник|Предмет для отпирания замка", "язык|Он изучал новый язык.|Средство общения|Часть тела",
    "лист|На столе лист бумаги.|Кусок бумаги|Часть растения", "свет|Он объехал весь свет.|Мир|Освещение",
    "шли|Часы шли точно.|Показывали время|Шагали", "золотое|У неё золотое сердце.|Доброе|Сделанное из золота",
    "нос|Нос лодки коснулся берега.|Передняя часть|Часть лица",
  ],
  kk: [
    "аяғы|Әңгіменің аяғы қызық болды.|Соңы|Адамның дене мүшесі", "жағасында|Көйлектің жағасында өрнек бар.|Киімнің мойын тұсында|Өзеннің шетінде",
    "шешкенді|Ол жұмбақ шешкенді ұнатады.|Жауабын табуды|Киімді сыпыруды", "басында|Жыл басында қар жауды.|Басталған кезде|Төбесінде",
    "жолын|Өлеңнің соңғы жолын оқыдым.|Бір қатарын|Жүретін соқпағын", "құлағы|Қазанның құлағы ыстық.|Ұстайтын тұсы|Есту мүшесі",
    "жеңіл|Тапсырма жеңіл екен.|Оңай|Салмағы аз", "салыпты|Ол қағазға сурет салыпты.|Бейнелепті|Ішіне қойыпты",
    "бас|Бас жүлдені алды.|Ең басты|Дене мүшесі", "күн|Бір күн өтті.|Уақыт өлшемі|Аспан денесі",
    "ат|Атам маған ат қойды.|Есім|Жылқы", "көз|Көз көреді.|Көру мүшесі|Бұлақтың бастауы",
    "жол|Кітаптан екі жол оқыдым.|Мәтіннің қатары|Жүретін соқпақ", "тіл|Ол үш тіл біледі.|Қатынас құралы|Дәм сезу мүшесі",
    "бір|Екеуінің ойы бір.|Бірдей, ортақ|Сан, мөлшер",
  ],
  en: [
    "head|She is the head of the team.|Leader|Body part", "blue|I feel blue today.|Sad|A colour",
    "full|My day is full of surprises.|Filled with many things|No longer hungry", "seed|The book planted a seed of hope.|A small beginning|Part of a plant",
    "spring|The spring gave fresh water.|A water source|A season", "country|We live in the country far from town.|Rural land|A nation",
    "name|She made a name for herself as a singer.|A reputation|A word you call someone", "mouth|We saw the mouth of a river.|Where a river ends|A body part",
    "light|This box is light.|Not heavy|Bright", "right|Turn right at the tree.|A direction|Correct",
    "bank|They sat on the river bank.|Land by water|A place for savings", "back|My back hurts.|Part of my body|Returning to a place",
    "well|The well is deep.|A water hole|In good health", "wind|The wind shakes the leaves.|Moving air|To turn a key repeatedly",
    "time|It is time for lunch.|A moment in the day|A turn in a game",
  ],
};
const tokens = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:[-'’][\p{L}\p{M}]+)*/gu) ?? [];
// ASR normalisation folds distinct Kazakh letters. Show the exact book spelling.
function contentWords(s: string, language: Language) {
  const keys = new Set(foldedWords(s, language));
  return tokens(s).filter(w => keys.has(normalizeWord(w)));
}
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
const shorten = (s: string) => s.length < 118 ? s : s.slice(0, 114).replace(/\s+\S*$/u, "") + "…";

export function choicesFor(answer: string, wrong: string[], seed: string) {
  const list = unique([answer, ...wrong]).slice(0, 3);
  let n = 19;
  for (const c of seed) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  list.splice(n % list.length, 0, list.shift()!);
  return list;
}

/** Pause only on an event from the part just read. The same slot
 * is then removed from the closing questions so it is scored once. */
export function chapterTask(input: StoryInput, first: boolean) {
  return buildTasks(input).find(q => q.task === (first ? "opening" : "cause"));
}

export function remainingTasks(tasks: StoryTask[], attempted: StoryTask[]) {
  const done = new Set(attempted.map(t => t.task));
  return tasks.filter(t => !done.has(t.task));
}

export function buildTasks(input: StoryInput, glossary: GlossaryEntry[] = [], items: unknown[] = [], scenes: Scene[] = []): StoryTask[] {
  const { language, guideLanguage, text, title, age } = input;
  const parts = passagesFor(text);
  if (!parts.length) return [];
  const c = copy[guideLanguage], l = copy[language];
  const lines = parts.flatMap(p => storySentences(p).map(line => ({ line: shorten(line), evidence: p })))
    .filter(x => tokens(x.line).length > 0);
  if (!lines.length) return [];
  const pair = guideLanguage === language ? readingPair(language, text) : undefined;
  const allWords = new Set(tokens(text));
  const words = unique(contentWords(parts.join(" "), language));
  const pool = pairs[language].map(pair => pair.split("|")).filter(([word]) => allWords.has(word));
  const gloss = glossary.filter(g => g.synonyms.length && allWords.has(g.word.toLowerCase()));
  const variants = unique(lines.map(x => x.line));
  const row = (fraction: number) => lines[Math.round((lines.length - 1) * fraction)];
  const source = (word: string) => parts.find(p => tokens(p).includes(word.toLowerCase()))
    ?? text.split(/\n+/u).find(p => tokens(p).includes(word.toLowerCase())) ?? "";
  const absent = l.extra.filter(word => !allWords.has(word));
  const positions = [0, .28, .39, .45, .51, .62, 1, .75, .15, .85];

  return readingPlan(age).map((slot, i) => {
    const { task, process } = slot;
    const make = (question: string, answer: string, wrong: string[], evidence: string, passageText?: string, otherText?: string): StoryTask => ({
      ...slot, kind: process === "fact" ? "what" : "how", question, answer, accepted: [answer], evidence,
      choices: choicesFor(answer, wrong, question + title + i), passageText, otherText,
    });
    if (task === "picture" && scenes.length > 1) {
      const choices = scenes.slice(0, 3);
      const selected = choices[1];
      return { ...make(c.picture, selected.label, choices.map(x => x.label), selected.passage, shorten(selected.passage)),
        pictures: Object.fromEntries(choices.map(x => [x.label, x.src])) };
    }
    const item = items[i];
    if (validItem(item, slot, parts, s => childSafe(s) && !/@|www\.|(?:\d[ ().-]*){7}/iu.test(s))) {
      return make(item.question, item.answer, [item.wrongOne, item.wrongTwo], parts[item.passage],
        ["meaning", "synonym", "antonym", "word", "compare"].includes(task) ? parts[item.passage] : undefined, item.otherText);
    }
    const { line, evidence } = row(positions[i]);
    if (task === "synonym" && gloss.length) {
      const g = gloss[0];
      return make(c.synonym + " «" + g.word + "»?", g.synonyms[0], [...gloss.slice(1).map(e => e.synonyms[0]), ...absent], source(g.word), source(g.word));
    }
    if ((task === "synonym" || task === "antonym") && pool.length) {
      const [word, similar, opposite] = pool[task === "antonym" ? pool.length - 1 : 0];
      return make(c[task] + " «" + word + "»?", task === "synonym" ? similar : opposite,
        [opposite, similar, ...absent], source(word), source(word));
    }
    if (task === "meaning") {
      const sense = senses[language].map(pair => pair.split("|")).find(([word]) => source(word));
      if (sense) {
        const [word, example, definition, other] = sense;
        return make(c.meaning + " «" + word + "»" + (guideLanguage === "ru" ? "?" : ""), definition, [other], source(word), example);
      }
    }
    if (task === "main" && pair) return make(c.idea, pair.theme, pair.wrong, pair.evidence);
    if (task === "main") {
      const a = contentWords(row(0).evidence, language)[0] || tokens(row(0).line)[0];
      const b = contentWords(row(1).evidence, language).find(w => w !== a) || tokens(row(1).line).slice(-1)[0];
      return make(c.main, a + l.pair + b, l.away.filter(s => !contentWords(s, language).some(w => allWords.has(w))), row(0).evidence + "\n\n" + row(1).evidence);
    }
    if (task === "title" || task === "picture") {
      const [answer, ...wrong] = task === "title" ? c.heading : c.scene;
      return make(task === "title" ? c.title.replace("%", title) : c.picture, answer, wrong, row(0).evidence, row(0).line);
    }
    if (task === "word") {
      const example = lines.find(x => /[?!]/u.test(x.line) && !/[?!]{2}/u.test(x.line)) ?? lines.find(x => x.line.endsWith(".") && !/[?!]/u.test(x.line));
      if (example) return make(c.sound, c.tone[example.line.includes("?") ? 0 : example.line.includes("!") ? 1 : 2], c.tone, example.evidence, example.line);
    }
    if (task === "compare") {
      if (pair) return make(pair.question, pair.answer, pair.wrong, pair.evidence, pair.evidence, pair.other);
      for (const entry of glossary.slice().reverse()) {
        const token = [entry.word, ...(entry.forms ?? [])].find(w => allWords.has(w.toLowerCase()));
        if (!token || !entry.meaning) continue;
        const paragraph = source(token);
        const alternatives = unique(contentWords(paragraph, language)).filter(w => w !== token.toLowerCase());
        if (paragraph) return make(c.glossary, token.toLowerCase(), [...alternatives, ...absent], paragraph, paragraph, entry.meaning);
      }
      for (const p of parts) {
        const word = contentWords(p, language).find(w => parts.some(q => q !== p && tokens(q).includes(w)));
        if (!word) continue;
        const q = parts.find(q => q !== p && tokens(q).includes(word))!;
        const distractors = words.filter(w => !tokens(p).includes(w) || !tokens(q).includes(w));
        return make(c.compare, word, [...distractors, ...absent], p + "\n\n" + q, p, q);
      }
    }
    if (variants.length >= 3) {
      if (task === "opening" || task === "ending") {
        const first = task === "opening";
        const target = first ? lines[0] : lines[lines.length - 1];
        return make(c[task], target.line, [row(.5).line, row(first ? 1 : 0).line, ...variants], target.evidence);
      }
      const mid = Math.max(1, Math.min(lines.length - 2, Math.round(positions[i] * (lines.length - 1))));
      if (["cause", "change", "synonym", "antonym", "compare"].includes(task)) {
        const reverse = task === "antonym";
        const both = task === "change" || task === "compare";
        const lead = lines[mid + (reverse ? 1 : -1)];
        const tail = lines[mid + 1];
        if (lines.filter(x => x.line === lead.line).length === 1) {
          const bad = variants.filter(v => v !== lead.line && (!both || v !== tail.line));
          return make(both ? c.change : reverse ? c.after : c.cause, lines[mid].line, [...bad, ...absent],
            unique([lines[mid - 1].evidence, lines[mid].evidence, tail.evidence]).join("\n\n"), lead.line, both ? tail.line : undefined);
        }
      }
    }
    const inLine = contentWords(line, language);
    const candidates = tokens(line).filter(w => inLine.includes(w));
    const word = candidates[i % candidates.length] || tokens(line)[i % tokens(line).length];
    const gap = line.replace(/[\p{L}\p{M}\p{N}]+(?:[-'’][\p{L}\p{M}]+)*/gu, w => w.toLowerCase() === word ? "___" : w);
    const label = task === "detail" ? c.detail : task === "person" ? c.person : c.context;
    return make(label, word, [...words.filter(w => !tokens(line).includes(w)), ...absent, ...words], evidence, gap);
  });
}
