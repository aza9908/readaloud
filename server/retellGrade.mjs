/**
 * retellGrade.mjs — checks a child's retelling and answers by meaning, without a language model.
 *
 * Shared by the Bookser server (fallback when Gemini has no key, fails or the family is over its
 * daily allowance) and the app (when the server is not there at all), so a child always gets a
 * real result: which parts of the story they told, which one they missed, and a warm sentence.
 *
 * How it works, in short:
 *  - words are normalised like src/lib/alignment.ts normalizeWord (NFKC, lower case, ё → е,
 *    Kazakh letters folded to their Russian look-alikes, since the recogniser mixes them);
 *  - small function words are dropped per language, and words are compared by a crude stem:
 *    long words by their first five letters, short words by all but the last letter
 *    («лиса» / «лису», «бала» / «балалар», «fox» / «foxes»);
 *  - a short list of common story verbs and nouns is folded into concepts, so «сказал» meets
 *    «ответил» and «пошёл» meets «побежал»; Gemini does the real synonym work when it is there;
 *  - names and characters (capitalised words, the most frequent nouns) weigh twice as much.
 *
 * It never invents a fact: every key point, question and expected answer is taken from the text.
 */

const KAZAKH_FOLD = { ә: "а", ғ: "г", қ: "к", ң: "н", ө: "о", ұ: "у", ү: "у", һ: "х", і: "и" };

/** The same normal form as alignment.ts normalizeWord: the two must agree on what a word is. */
export function normalizeWord(raw) {
  const written = String(raw ?? "").normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]+/gu, "");
  let out = "";
  for (const ch of written) out += KAZAKH_FOLD[ch] ?? ch;
  return out;
}

const STOPWORDS = {
  ru: `и в во на с со а но или что чтобы как так он она оно они я ты мы вы это этот эта эти тот та те то же у не ни бы ли
    был была было были быть есть его ее её их им ей ему нее него нему ним к ко о об от до для при про по за из над под
    там тут вот уже еще ещё очень только все всё весь вся всех сам сама свой своя свои своего себя себе мой моя твой
    когда тогда потом если где куда кто чем чего кого кому зачем почему который которая которые такой такая даже
    да нет ну ой ах вдруг снова опять тоже просто один одна одно раз жил жила жили однажды сказал сказала говорит
    стал стала стали может можно надо нужно будет будут мне меня тебя тебе нам нас вам вас тех пор тем том той этого этой`,
  kk: `және мен бен пен да де та те ол олар бұл осы сол мына ана бір үшін деп деді дейді еді екен болды болып бар жоқ
    ма ме ба бе па пе ғой қой ғана тек тағы да әрі не кім қалай қашан қайда неге мен сен біз сіз сендер өз өзі
    оның оны оған онда содан кейін соң дейін сияқты барлық бәрі әр өте ең енді міне күні ерте заманда бар екен`,
  en: `the a an and or but so then in on at to of for with from by into onto up down out over under was were is are am
    be been being he she it they i you we me him her them his hers its their our my your this that these those there
    here had have has do did does not no yes very just all some one once upon time said says say also too
    when where what who how why which while as if than again got get went go`,
};
const STOP = Object.fromEntries(Object.entries(STOPWORDS).map(([lang, list]) =>
  [lang, new Set(list.split(/\s+/u).filter(Boolean).map(normalizeWord))]));

/**
 * Common story words a child replaces with a near synonym. Each group becomes one concept.
 * Stems, matched like any other word (first five letters, or the whole short word).
 */
const CONCEPTS = {
  ru: [
    ["сказа", "ответ", "говор", "крикн", "спрос", "попрос", "позва"],
    ["пошел", "пошла", "пошли", "побеж", "отпра", "пойти", "убежа", "ушел", "ушла", "ушли", "пришел", "пришла", "пришли", "шел", "шла"],
    ["радос", "обрад", "весел", "счаст", "смеял", "засме"],
    ["испуг", "боялс", "боится", "страш", "напуг"],
    ["нашел", "нашла", "нашли", "отыск"],
    ["помог", "помощ", "выруч"],
    ["друзь", "друг", "подру", "дружб", "подруж"],
    ["дом", "домой", "дома", "избу", "избе", "изба", "хата"],
    ["больш", "огром"],
    ["мален", "крохо", "малыш"],
    ["съел", "съела", "съели", "скуша", "проглот"],
    ["спать", "уснул", "уснула", "заснул", "заснула", "спал", "спала"],
    ["конец", "наконе", "закон", "кончи"],
    ["мальч", "парен", "сынок"],
    ["девоч", "девушк", "дочка", "дочь"],
    ["огоне", "огонь", "огня", "огоньк", "пламя", "костер"],
    ["родни", "ручей", "ручья", "источ"],
    ["дорог", "тропи", "тропк", "путь"],
  ],
  kk: [
    ["айтты", "деді", "жауап", "сурады", "шакыр"],
    ["барды", "кетти", "жугир", "журди", "келди", "шыкты", "кайтты"],
    ["куанд", "куаныш", "кулди", "кулип", "шаттан"],
    ["коркт", "коркып", "корык", "уреил"],
    ["тапты", "таппа", "тауып"],
    ["комек", "комект"],
    ["дос", "достар", "доста", "досым", "досы"],
    ["уи", "уйге", "уиге", "уиде", "уйде", "уйи"],
    ["улкен", "зор"],
    ["кишке", "кишки", "кишкен", "бопе"],
    ["жеди", "жеп", "жеуге"],
    ["уктад", "уктап", "уйкта", "уйкы"],
    ["бала", "балал", "ул", "кыз"],
  ],
  en: [
    ["said", "told", "tell", "asked", "ask", "answe", "shout", "cried", "called"],
    ["went", "walke", "ran", "run", "runs", "goes", "came", "come", "left", "headed", "hurri"],
    ["happy", "glad", "joyfu", "laugh", "smile"],
    ["scare", "afrai", "fear", "fright"],
    ["found", "find", "finds"],
    ["help", "helpe", "helps"],
    ["frien", "pal", "pals", "buddy"],
    ["home", "house"],
    ["big", "huge", "large", "giant", "great"],
    ["littl", "small", "tiny"],
    ["ate", "eat", "eats", "eaten"],
    ["slept", "sleep", "asleep"],
    ["boy", "kid", "lad"],
    ["girl", "daugh"],
  ],
};

/** The stem two words are compared on: the first five letters of a long word, a short word whole. */
export function stem(word) {
  return word.length > 5 ? word.slice(0, 5) : word;
}

/** Do two normalised words mean the same thing for a young reteller? */
export function sameWord(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const shortest = Math.min(a.length, b.length);
  let prefix = 0;
  while (prefix < shortest && a[prefix] === b[prefix]) prefix++;
  if (shortest >= 5) return prefix >= 5;
  // Short words: «лиса» / «лису», «дед» / «деда», «бала» / «балалар», «fox» / «foxes».
  return shortest >= 3 && prefix >= Math.max(3, shortest - 1);
}

const conceptCache = new Map();
function conceptsOf(language) {
  if (!conceptCache.has(language)) {
    conceptCache.set(language, (CONCEPTS[language] ?? []).map(group => group.map(normalizeWord)));
  }
  return conceptCache.get(language);
}

/** The concept a word belongs to, or the word itself. */
function conceptKey(word, language) {
  const groups = conceptsOf(language);
  for (let i = 0; i < groups.length; i++) {
    if (groups[i].some(entry => entry === word || (entry.length >= 4 && word.startsWith(entry)) || (word.length >= 3 && sameWord(word, entry) && Math.min(word.length, entry.length) >= 4))) {
      return "#" + language + i;
    }
  }
  return null;
}

/** The words of a text, normalised, with how they were written (to spot names). */
function wordsOf(text) {
  return [...String(text ?? "").matchAll(/[\p{L}\p{M}\p{N}]+(?:[-'’][\p{L}\p{M}]+)*/gu)].map(match => ({
    raw: match[0], word: normalizeWord(match[0]), index: match.index ?? 0,
  })).filter(entry => entry.word);
}

/** Content words of a text: no function words, at least three letters (two-letter Kazakh roots are rare). */
export function contentWords(text, language) {
  const stop = STOP[language] ?? STOP.ru;
  return wordsOf(text).map(entry => entry.word).filter(word => word.length >= 3 && !stop.has(word) && !/^\d+$/u.test(word));
}

/** Sentences of a text, with their closing punctuation, the way shyraq-talk.mjs cuts them. */
export function storySentences(text) {
  const clean = String(text ?? "").replace(/[*_#`>]/gu, "").replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  return (clean.match(/[^.!?…]+(?:[.!?…]+[»”"')]*|$)/gu) ?? [clean]).map(part => part.trim().replace(/^[—–-]\s*/u, "")).filter(Boolean);
}

/**
 * Names and characters of a story: capitalised words that are not just sentence openers, and the
 * most frequent content words (a tale's «дед», «репка», «түлкі» are characters too).
 * Returns normalised words, most important first.
 */
export function storyCharacters(text, language) {
  const stop = STOP[language] ?? STOP.ru;
  const capital = new Map();
  const lower = new Set();
  const frequency = new Map();
  for (const sentence of storySentences(text)) {
    wordsOf(sentence).forEach((entry, position) => {
      const { raw, word } = entry;
      if (word.length < 3 || stop.has(word)) return;
      const key = stem(word);
      frequency.set(key, (frequency.get(key) ?? 0) + 1);
      if (/^\p{Lu}/u.test(raw)) {
        const seen = capital.get(key) ?? { word, inside: 0, all: 0 };
        seen.all++;
        if (position > 0) seen.inside++;
        capital.set(key, seen);
      } else lower.add(key);
    });
  }
  const names = [...capital.entries()]
    // A capital inside a sentence is a name; at the start it counts only if the word repeats and is never written small.
    .filter(([key, seen]) => seen.inside > 0 || (seen.all >= 2 && !lower.has(key)))
    .sort((a, b) => b[1].all - a[1].all)
    .map(([, seen]) => seen.word);
  const nameKeys = new Set(names.map(stem));
  const frequent = [...frequency.entries()]
    .filter(([key, count]) => count >= 2 && key.length >= 3 && !nameKeys.has(key))
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key]) => key);
  return [...names, ...frequent];
}

/** The written form of a normalised word, as it appears in the text (for questions and answers). */
function writtenForm(text, word) {
  for (const entry of wordsOf(text)) if (sameWord(entry.word, word)) return entry.raw;
  return word;
}

const clipPhrase = (sentence, words = 14) => {
  const parts = sentence.replace(/[.!?…]+[»”"')]*$/u, "").split(/\s+/u);
  return parts.length > words ? parts.slice(0, words).join(" ") + "…" : parts.join(" ");
};

/**
 * 3–6 key points of the story taken from its own sentences: how it starts (who), the most
 * telling middle sentences (what happened) and how it ends. Each point keeps its content words.
 */
export function keyPoints(text, language, limit = 6) {
  const all = storySentences(String(text ?? "").slice(0, 6000))
    .map((sentence, index) => ({ sentence, index, words: contentWords(sentence, language) }))
    .filter(entry => entry.words.length >= 2);
  if (!all.length) return [];
  const characters = storyCharacters(text, language);
  const isCharacter = word => characters.some(name => sameWord(name, word));
  const frequency = new Map();
  for (const entry of all) for (const word of new Set(entry.words.map(stem))) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  const salience = entry => entry.words.reduce((sum, word) => sum + (isCharacter(word) ? 2 : 0) + Math.min(3, frequency.get(stem(word)) ?? 1), 0)
    / Math.sqrt(entry.words.length);
  const count = Math.max(1, Math.min(limit, all.length <= 3 ? all.length : all.length <= 8 ? 4 : all.length <= 16 ? 5 : 6));
  const chosen = new Set([all[0], all[all.length - 1]].slice(0, count));
  const middle = all.slice(1, -1).sort((a, b) => salience(b) - salience(a));
  for (const entry of middle) { if (chosen.size >= count) break; chosen.add(entry); }
  return [...chosen].sort((a, b) => a.index - b.index).map((entry, order, list) => ({
    point: clipPhrase(entry.sentence),
    words: entry.words,
    // The opening (who) and the ending (how it ended) carry a little more weight than any middle detail.
    weight: order === 0 || order === list.length - 1 ? 1.25 : 1,
    character: entry.words.some(isCharacter),
  }));
}

/** How much of `target` words the `said` words cover, names and characters counting double. */
function coverage(target, said, language, characters) {
  if (!target.length) return { share: 0, matched: 0 };
  const saidConcepts = new Set(said.map(word => conceptKey(word, language)).filter(Boolean));
  let total = 0, got = 0, matched = 0;
  for (const word of new Set(target)) {
    const weight = characters.some(name => sameWord(name, word)) ? 2 : 1;
    total += weight;
    const concept = conceptKey(word, language);
    if (said.some(other => sameWord(other, word))) { got += weight; matched++; }
    // A near synonym («пошёл» for «побежал») is good evidence but weaker than the word itself.
    else if (concept && saidConcepts.has(concept)) { got += weight * 0.75; matched += 0.5; }
  }
  return { share: got / total, matched };
}

export const FEEDBACK = {
  ru: {
    great: "Ты рассказываешь очень понятно, всё главное на месте!",
    good: "Главное в рассказе есть!",
    some: "Спасибо за рассказ! Кое-что из истории уже есть.",
    none: "Спасибо за попытку! Давай вспомним историю вместе.",
    hint: "А помнишь ещё вот это: {point}?",
    empty: "Рассказа пока не слышно. Попробуй рассказать, что было в книге.",
  },
  kk: {
    great: "Өте түсінікті айтып бердің, ең бастысының бәрі бар!",
    good: "Ең бастысын айттың!",
    some: "Айтып бергеніңе рақмет! Біраз нәрсені есіңе түсірдің.",
    none: "Байқап көргеніңе рақмет! Әңгімені бірге еске түсірейік.",
    hint: "Мынаны есіңе түсірші: {point}.",
    empty: "Әзірге әңгімені естімедім. Кітапта не болғанын айтып көр.",
  },
  en: {
    great: "You told it very clearly, everything important is there!",
    good: "You told the main part of the story!",
    some: "Thanks for telling me! You remembered some of it.",
    none: "Thanks for trying! Let's remember the story together.",
    hint: "Do you remember this part too: {point}?",
    empty: "I didn't hear a retelling yet. Try telling me what happened in the book.",
  },
};
// Russian copy avoids the past tense of «ты» («вспомнил/вспомнила»): the child's gender is unknown.

/** One warm sentence: praise first, then a hint at one missed point. Exported for the server. */
export function retellFeedback(language, score, missed) {
  const copy = FEEDBACK[language] ?? FEEDBACK.ru;
  const praise = score >= 80 ? copy.great : score >= 50 ? copy.good : score >= 15 ? copy.some : copy.none;
  return missed.length ? praise + " " + copy.hint.replace("{point}", missed[0]) : praise;
}

/**
 * Grades a retelling against the story by meaning, offline.
 * → { score 0–100, covered: string[], missed: string[], feedback, offline: true }
 */
export function gradeRetelling({ text, retelling, language }) {
  const lang = Object.hasOwn(FEEDBACK, language) ? language : "ru";
  const points = keyPoints(text, lang);
  const said = contentWords(retelling, lang);
  if (!said.length || !points.length) {
    return { score: 0, covered: [], missed: points.map(p => p.point).slice(0, 3),
      feedback: said.length ? retellFeedback(lang, 0, []) : FEEDBACK[lang].empty, offline: true };
  }
  const characters = storyCharacters(text, lang);
  let total = 0, earned = 0;
  const covered = [], missed = [];
  for (const point of points) {
    const { share, matched } = coverage(point.words, said, lang, characters);
    // Half of a point's meaning words (names count double) is a full retelling of it; a child
    // never repeats a sentence word for word. One lone common word is not yet the point.
    const credit = matched === 0 ? 0 : Math.min(1, share / 0.5) * (matched <= 1 && point.words.length > 3 && share < 0.34 ? 0.5 : 1);
    total += point.weight;
    earned += point.weight * credit;
    (credit >= 0.5 ? covered : missed).push(point.point);
  }
  const score = Math.round(100 * earned / total);
  return { score, covered, missed, feedback: retellFeedback(lang, score, missed), offline: true };
}

// ─────────────────────────── Questions: кто? что? как? ───────────────────────────

export const QUESTIONS = {
  ru: { who: "Кто главный герой этой истории?", what: "Что случилось в начале истории?", how: "Чем закончилась история?",
    whoAbout: "Про кого эта история?" },
  kk: { who: "Бұл әңгіменің басты кейіпкері кім?", what: "Әңгіменің басында не болды?", how: "Әңгіме қалай аяқталды?",
    whoAbout: "Бұл әңгіме кім туралы?" },
  en: { who: "Who is the main character of this story?", what: "What happened at the beginning?", how: "How did the story end?",
    whoAbout: "Who is this story about?" },
};

/**
 * Three simple questions from the text itself: who (the main character, the most frequent name),
 * what (the first sentence where something happens) and how (how it ended).
 * → [{ kind, question, answer, accepted: string[] }]
 */
export function localQuestions({ text, language }) {
  const lang = Object.hasOwn(QUESTIONS, language) ? language : "ru";
  const q = QUESTIONS[lang];
  const sentences = storySentences(String(text ?? "").slice(0, 6000)).filter(s => contentWords(s, lang).length >= 2);
  if (!sentences.length) return [];
  const characters = storyCharacters(text, lang);
  const questions = [];
  if (characters.length) {
    const hero = writtenForm(text, characters[0]);
    const answer = hero.charAt(0).toLocaleUpperCase(lang) + hero.slice(1);
    questions.push({ kind: "who", question: q.who, answer, accepted: [answer] });
  }
  // The first action: skip an opening that only introduces the hero («Жил-был…», «Once upon a time…»)
  // when there is a later sentence to ask about.
  // «Однажды…», «Бір күні…», «One day…» in the first half is where the story starts moving.
  const opening = /^(жил|жила|жили|жил-был|жила-была|жили-были|ерте|баяғыда|бар екен|once upon|there (was|lived|once))/iu;
  const turn = /^(однажды|как-то|вдруг|бір күні|бірде|кенет|one day|suddenly)/iu;
  const half = sentences.slice(0, Math.max(2, Math.ceil(sentences.length / 2)));
  const at = half.findIndex(s => turn.test(s));
  const actionIndex = at >= 0 ? at : sentences.length > 2 && opening.test(sentences[0]) ? 1 : 0;
  const action = sentences[actionIndex];
  const near = index => sentences[index] && index !== actionIndex ? [clipPhrase(sentences[index])] : [];
  questions.push({ kind: "what", question: q.what, answer: clipPhrase(action), accepted: near(actionIndex + 1) });
  const lastIndex = sentences.length - 1;
  // The sentence before the last is accepted too: «they went home» answers «how did it end» well enough.
  if (lastIndex !== actionIndex) {
    questions.push({ kind: "how", question: q.how, answer: clipPhrase(sentences[lastIndex]),
      accepted: lastIndex - 1 > actionIndex ? near(lastIndex - 1) : [] });
  }
  return questions.slice(0, 3);
}

export const VERDICT = {
  ru: { right: ["Верно! Молодец!", "Правильно! Здорово!", "Да, так и было!"], partly: "Почти! А ещё: {answer}.",
    wrong: "Ничего страшного! В книге так: {answer}." },
  kk: { right: ["Дұрыс! Жарайсың!", "Дұп-дұрыс! Тамаша!", "Иә, дәл солай болды!"], partly: "Сәл қалды! Тағы бір нәрсе: {answer}.",
    wrong: "Ештеңе етпейді! Кітапта былай: {answer}." },
  en: { right: ["Right! Well done!", "Correct! Great job!", "Yes, that's what happened!"], partly: "Almost! Also: {answer}.",
    wrong: "That's okay! In the book: {answer}." },
};

/** The spoken reply to an answer, in the book's language. Exported for the server. */
export function answerFeedback(language, verdict, answer, turn = 0) {
  const copy = VERDICT[language] ?? VERDICT.ru;
  const plain = String(answer ?? "").replace(/[.!?…]+$/u, "");
  if (verdict === "right") return copy.right[turn % copy.right.length];
  return (verdict === "partly" ? copy.partly : copy.wrong).replace("{answer}", plain);
}

/**
 * Checks one spoken answer by meaning against the expected answer and its accepted variants.
 * → { verdict: "right" | "partly" | "wrong", feedback, offline: true }
 */
export function checkAnswer({ answer, expected, accepted = [], language, kind, turn = 0 }) {
  const lang = Object.hasOwn(VERDICT, language) ? language : "ru";
  const said = contentWords(answer, lang);
  const variants = [expected, ...accepted].filter(v => typeof v === "string" && v.trim());
  let verdict = "wrong";
  if (said.length) {
    for (const variant of variants) {
      const target = contentWords(variant, lang);
      if (!target.length) continue;
      const { share, matched } = coverage(target, said, lang, kind === "who" ? target : []);
      // A name or a short variant is right as soon as it is said; a sentence needs half its meaning.
      const right = target.length <= 2 ? matched >= 1 : share >= 0.5 || matched >= 3;
      const partly = matched >= 1;
      if (right) { verdict = "right"; break; }
      if (partly) verdict = "partly";
    }
  }
  return { verdict, feedback: answerFeedback(lang, verdict, expected, turn), offline: true };
}
