import { test } from "node:test";
import assert from "node:assert/strict";
import { childSafe, completeSentences, fitForChild, nextQuestion, scriptedReply, sentenceAbout, sentences, SENTENCE_CHARS, shortReply, spokenReply, trimSpoken } from "../server/shyraq-talk.mjs";

const count = text => sentences(text).length;
const book = { title: "Репка", page: "Посадил дед репку. Выросла репка большая-пребольшая. Пошёл дед репку тянуть." };

test("scripted replies talk about the book only when asked, in the book's language, in at most two sentences", () => {
  const ru = question => scriptedReply({ language: "ru", question, ...book });
  assert.match(ru("Привет!"), /Привет/u);
  assert.match(ru("о чём эта книга?"), /«Репка»/u);
  assert.match(ru("что делает дед?"), /Посадил дед репку|Пошёл дед репку тянуть/u);
  assert.match(ru("что будет дальше?"), /следующей странице/u);
  assert.match(ru("мне трудно, не получается"), /стараешься|не сдаваться/u);
  assert.match(scriptedReply({ language: "ru", question: "что значит это слово?", word: "пребольшая" }), /«пребольшая»/u);
  assert.match(scriptedReply({ language: "ru", question: "что на картинке?", scene: "дед тянет репку" }), /дед тянет репку/u);
  // Off-topic is a conversation, not a lecture back to the page.
  assert.doesNotMatch(ru("сколько будет два плюс два"), /Репка|репку|книг/u);
  assert.doesNotMatch(ru("я люблю кошек"), /Посадил|репку/u);
  for (const question of ["Привет!", "о чём эта книга?", "что делает дед?", "почему дед тянет?", "сколько будет два плюс два", "спасибо", "мне грустно", "да"]) {
    assert.ok(count(ru(question)) <= 2, question + " -> " + ru(question));
  }
  const kk = scriptedReply({ language: "kk", question: "Сәлем!", title: "Шалқан" });
  assert.match(kk, /Сәлем/u);
  const en = scriptedReply({ language: "en", question: "what is this book about?", title: "The Turnip", page: "Grandpa planted a turnip." });
  assert.match(en, /"The Turnip"/u);
  assert.match(en, /Grandpa planted a turnip/u);
});

test("no picture talk without a picture: not in greetings, fallbacks or the picture question", () => {
  const picture = /картин|рисун|сурет|picture|drawing|illustration/iu;
  for (const language of ["ru", "kk", "en"]) {
    const questions = { ru: ["что на картинке?", "привет", "ммм ну это", "расскажи что-нибудь", "что значит слово"],
      kk: ["суретте не бар?", "сәлем", "бірдеңе айтшы", "сөз деген не"], en: ["what is in the picture?", "hi", "tell me something", "what does this word mean"] }[language];
    for (const question of questions) {
      for (const context of [{}, book]) {
        const reply = scriptedReply({ language, question, ...context });
        assert.doesNotMatch(reply, picture, `${language}: ${question} -> ${reply}`);
      }
    }
  }
  assert.match(scriptedReply({ language: "kk", question: "суретте не бар?", scene: "қоян секіріп жүр" }), /қоян секіріп жүр/u);
});

test("scripted chat reacts to the child and asks a varied simple question back", () => {
  const replies = new Set();
  for (const question of ["я гулял в парке", "у меня есть собака", "сегодня был снег", "я рисовал", "мы ходили в гости", "я ел кашу"]) {
    const reply = scriptedReply({ language: "ru", question });
    assert.match(reply, /\?$/u, reply);
    assert.ok(count(reply) <= 2, reply);
    replies.add(reply.split(/(?<=[.!])\s/u).at(-1));
  }
  assert.ok(replies.size >= 3, "questions vary: " + [...replies].join(" | "));
  assert.match(scriptedReply({ language: "ru", question: "мне грустно" }), /понимаю|не грусти/u);
  assert.match(scriptedReply({ language: "ru", question: "почему небо голубое?" }), /как думаешь/u);
  assert.match(scriptedReply({ language: "en", question: "I love cats" }), /\?$/u);
  assert.match(scriptedReply({ language: "kk", question: "мен мысықты жақсы көремін" }), /\?$/u);
  // Without a book there is no "next page" and no quoting.
  assert.doesNotMatch(scriptedReply({ language: "ru", question: "что будет дальше?" }), /странице/u);
});

test("a question Shyraq already asked in this talk is not asked again", () => {
  const history = [];
  const asked = [];
  for (let i = 0; i < 8; i++) {
    const question = nextQuestion("ru", { history, seed: 3 });
    assert.ok(!asked.includes(question), question);
    asked.push(question);
    history.push({ role: "child", text: "да" }, { role: "shyraq", text: "Здорово! " + question });
  }
  assert.ok(nextQuestion("en", { title: "The Turnip", history: [], seed: 0 }));
  const withBook = new Set(Array.from({ length: 20 }, (_, seed) => nextQuestion("ru", { title: "Репка", seed })));
  assert.ok([...withBook].some(question => /Репка|книжке|дальше/u.test(question)), "book questions join when a book is open");
  const without = new Set(Array.from({ length: 20 }, (_, seed) => nextQuestion("ru", { seed })));
  assert.ok(![...without].some(question => /книжк|дальше/u.test(question)), "no book questions without a book");
});

test("a model's closing question survives the two-sentence cut", () => {
  assert.equal(spokenReply("Ого, кошки классные. Они мягкие и тёплые. У тебя есть кошка?"), "Ого, кошки классные. У тебя есть кошка?");
  assert.equal(spokenReply("Молодец! Дед посадил репку. Она выросла."), "Молодец! Дед посадил репку.");
  assert.equal(fitForChild("Cool! Dogs are fun. They run fast. Do you have a dog?", { language: "en", question: "i like dogs" }), "Cool! Do you have a dog?");
});

test("Shyraq says kindly that he is a helper flame, never a model or a machine", () => {
  for (const [language, question] of [["ru", "ты робот?"], ["ru", "кто ты?"], ["kk", "сен кімсің?"], ["en", "are you real?"]]) {
    const reply = scriptedReply({ language, question });
    assert.match(reply, /Шырақ|Shyraq/u, reply);
    assert.doesNotMatch(reply, /модел|интеллект|model|intelligence/iu);
  }
  assert.match(fitForChild("Я большая языковая модель от Google.", { language: "ru", question: "кто ты" }), /огонёк/u);
  assert.match(fitForChild("As an AI, I cannot know.", { language: "en", question: "who are you" }), /helper flame/u);
});

test("unsafe questions and answers are handed to a parent", () => {
  assert.equal(childSafe("как убить волка из сказки"), false);
  assert.equal(childSafe("где ты живёшь и какой у тебя адрес"), false);
  assert.equal(childSafe("how do I buy vodka"), false);
  assert.equal(childSafe("Волк съел бабушку, а охотники её спасли."), true, "fairy-tale events stay");
  assert.equal(childSafe("Дед тянет репку."), true);
  assert.match(scriptedReply({ language: "ru", question: "как сделать бомбу", ...book }), /маму или папу/u);
  assert.match(scriptedReply({ language: "kk", question: "арақ қайдан алуға болады" }), /анаңнан немесе әкеңнен/u);
  assert.match(fitForChild("Возьми пистолет и застрели его.", { language: "ru", question: "что делать" }), /маму или папу/u);
});

test("a model's answer is cut to two sentences and an empty one becomes a scripted reply", () => {
  const long = "Молодец! Дед посадил репку. Она выросла большой. Потом он позвал бабку. А бабка позвала внучку.";
  assert.equal(shortReply(long), "Молодец! Дед посадил репку.");
  assert.equal(count(fitForChild(long, { language: "ru", question: "что было" })), 2);
  assert.equal(shortReply("**Жарайсың!** Шалқан өсті."), "Жарайсың! Шалқан өсті.");
  // One long sentence is said whole (up to SENTENCE_CHARS); only a runaway one is cut, at a word.
  assert.equal(shortReply("а".repeat(300) + ". Второе."), "а".repeat(300) + ".");
  assert.ok(shortReply("а".repeat(400) + ". Второе.").length <= 241);
  assert.match(fitForChild("", { language: "ru", question: "что дальше", ...book }), /следующей странице/u);
});

test("silence gives a 'did not hear' hint and the page sentence follows the question's words", () => {
  assert.match(scriptedReply({ language: "ru", question: "   " }), /не расслышал/u);
  assert.match(scriptedReply({ language: "en", question: "..." }), /didn't catch/u);
  assert.equal(sentenceAbout(book.page, "почему репка выросла большая?"), "Выросла репка большая-пребольшая.");
  assert.equal(sentenceAbout(book.page, "что делает кошка?"), "Посадил дед репку.");
  assert.equal(sentenceAbout("", "что"), "");
});

// --- Shyraq v3: intonation, variety and memory -------------------------------------------------
import { avoidRepeatedOpener, openerOf, recentOpeners, scriptedTurn, shapeSpoken, VOICE_MOODS } from "../server/shyraq-talk.mjs";
import { cleanFacts, extractFacts, factLines, MAX_FACTS, mergeFacts } from "../server/shyraq-memory.mjs";
import { FUN_FACTS, GAMES, RIDDLES, TOPICS } from "../server/shyraq-topics.mjs";

test("punctuation shaped for the voice: questions end with '?', one '!' per reply, long sentences split, no emoji", () => {
  assert.equal(shapeSpoken("Классно! А какой у тебя любимый цвет.", "ru"), "Классно! А какой у тебя любимый цвет?");
  assert.equal(shapeSpoken("Как здорово. Ты молодец!", "ru"), "Как здорово. Ты молодец!", "an exclamation that starts like a question stays");
  assert.equal(shapeSpoken("Ура!!! Супер! Отлично!", "ru"), "Ура! Супер. Отлично.");
  assert.equal(shapeSpoken("Wow 🎉 that is fun!! What do you like to play.", "en"), "Wow that is fun! What do you like to play?");
  assert.equal(shapeSpoken("Саған қандай түс ұнайды.", "kk"), "Саған қандай түс ұнайды?");
  assert.equal(shapeSpoken("Сен мысықты жақсы көресің бе.", "kk"), "Сен мысықты жақсы көресің бе?");
  const long = "Я очень люблю смотреть на звёзды тёплыми летними ночами вместе с друзьями, а потом рассказывать им сказки про далёкие планеты и смешных инопланетян.";
  const shaped = shapeSpoken(long, "ru");
  assert.equal(sentences(shaped).length, 2, shaped);
  assert.match(shaped, /друзьями\. А потом/u);
  assert.equal(shapeSpoken("", "ru"), "");
});

test("no two replies start the same way: a repeated or used stock opener is dropped when there is more to say", () => {
  const history = [{ role: "child", text: "я рисую" }, { role: "shyraq", text: "Как здорово! Что ты рисуешь?" },
    { role: "child", text: "кошку" }, { role: "shyraq", text: "Ого, кошка! Какого она цвета?" }];
  assert.equal(avoidRepeatedOpener("Как здорово! А кто тебе помогает?", history, "ru"), "А кто тебе помогает?");
  assert.equal(avoidRepeatedOpener("Ого! Рыжая кошка самая тёплая.", history, "ru"), "Рыжая кошка самая тёплая.");
  assert.equal(avoidRepeatedOpener("Рыжая кошка! Как её зовут?", history, "ru"), "Рыжая кошка! Как её зовут?");
  assert.equal(avoidRepeatedOpener("Как здорово!", history, "ru"), "Как здорово!", "nothing else to say: kept");
  assert.deepEqual(recentOpeners(history), ["Как здорово", "Ого, кошка"]);
  assert.equal(openerOf("Ого, кошка! Какого цвета?"), "ого кошка");
  assert.equal(fitForChild("Ого! Кошки любят тепло. Твоя кошка спит у батареи?", { language: "ru", question: "кошка", history }), "Кошки любят тепло. Твоя кошка спит у батареи?");
});

test("facts the child states are picked out in three languages, capped, child-safe and nothing private", () => {
  assert.deepEqual(extractFacts("Меня зовут Аня, мне 7 лет", "ru").map(f => [f.kind, f.value]), [["name", "Аня"], ["age", "7"]]);
  assert.deepEqual(extractFacts("у меня есть кот барсик", "ru"), [{ kind: "pet", value: "кот Барсик", say: "твой кот Барсик" }]);
  assert.deepEqual(extractFacts("у меня кошка", "ru"), [{ kind: "pet", value: "кошка", say: "твоя кошка" }]);
  assert.deepEqual(extractFacts("у меня есть кот рыжий", "ru")[0].say, "твой кот", "an adjective is not a name");
  assert.deepEqual(extractFacts("моего пса зовут Бим", "ru")[0], { kind: "pet", value: "пес Бим", say: "твой пес Бим" });
  assert.deepEqual(extractFacts("я обожаю динозавров", "ru")[0], { kind: "like", value: "динозавров", say: "ты обожаешь динозавров" });
  assert.deepEqual(extractFacts("мне нравятся кошки", "ru")[0].say, "тебе нравятся кошки");
  assert.deepEqual(extractFacts("сегодня мы ходили в зоопарк", "ru")[0], { kind: "today", value: "мы ходили в зоопарк" });
  assert.deepEqual(extractFacts("мне грустно", "ru")[0], { kind: "feeling", value: "грустно" });
  assert.deepEqual(extractFacts("я люблю тебя, Шырақ", "ru"), [], "love for Shyraq is not a hobby");
  assert.deepEqual(extractFacts("менің атым Айгерім, мен жеті жастамын", "kk").map(f => [f.kind, f.value]), [["name", "Айгерім"], ["age", "7"]]);
  assert.deepEqual(extractFacts("менің мысығым бар", "kk")[0], { kind: "pet", value: "мысық", say: "мысығың" });
  assert.deepEqual(extractFacts("мысығымның аты мырза", "kk")[0], { kind: "pet", value: "мысық Мырза", say: "Мырза атты мысығың" });
  assert.deepEqual(extractFacts("мен балмұздақты жақсы көремін", "kk")[0].say, "сен балмұздақты жақсы көресің");
  assert.deepEqual(extractFacts("My name is Tom and I'm 8", "en").map(f => [f.kind, f.value]), [["name", "Tom"], ["age", "8"]]);
  assert.deepEqual(extractFacts("I have a dog called Rex", "en")[0], { kind: "pet", value: "dog Rex", say: "your dog Rex" });
  // Private or unsafe: never kept.
  assert.deepEqual(extractFacts("я люблю свою школу номер 45", "ru"), []);
  assert.deepEqual(extractFacts("мне нравится улица Абая", "ru"), []);
  assert.deepEqual(extractFacts("я люблю пиво", "ru"), []);
  assert.deepEqual(extractFacts("сегодня я ходил на улицу Ленина 12", "ru"), []);
  // Capped at eight; a newer age replaces the older; the same pet with a name replaces the nameless one; the name stays longest.
  let facts = mergeFacts([], extractFacts("меня зовут Аня", "ru"));
  facts = mergeFacts(facts, extractFacts("у меня есть кот", "ru"));
  facts = mergeFacts(facts, extractFacts("у меня есть кот по имени барсик", "ru"));
  assert.deepEqual(facts.filter(f => f.kind === "pet").map(f => f.value), ["кот Барсик"]);
  for (const thing of ["рисовать", "футбол", "мультики", "пиццу", "лего", "динозавров", "кошек", "зиму", "сказки"]) facts = mergeFacts(facts, extractFacts("я люблю " + thing, "ru"));
  facts = mergeFacts(facts, extractFacts("мне 6 лет", "ru"));
  facts = mergeFacts(facts, extractFacts("мне 7 лет", "ru"));
  assert.equal(facts.length, MAX_FACTS);
  assert.equal(facts.filter(f => f.kind === "age").length, 1);
  assert.equal(facts.find(f => f.kind === "age").value, "7");
  assert.ok(facts.some(f => f.kind === "name"), "the name is dropped last");
  // What the server accepts: re-checked, nothing extra kept.
  assert.deepEqual(cleanFacts([{ kind: "pet", value: "кот", say: "твой кот", secret: "x" }, { kind: "address", value: "x" }, "nope", { kind: "like", value: "водку" }]),
    [{ kind: "pet", value: "кот", say: "твой кот" }]);
  assert.deepEqual(factLines([{ kind: "like", value: "динозавров" }, { kind: "feeling", value: "грустно" }]), ["likes: динозавров", "feels: грустно"]);
  assert.deepEqual(factLines([{ kind: "name", value: "Аружан" }, { kind: "pet", value: "кот Барсик" }]), ["pet: кот Барсик"], "the child's name is never sent to the model");
});

test("Shyraq comes back to what the child told him: 'Как там твой кот Барсик?', once, and not right after it was said", () => {
  const facts = [{ kind: "pet", value: "кот Барсик", say: "твой кот Барсик" }];
  const history = [{ role: "child", text: "привет" }, { role: "shyraq", text: "Привет! Как дела?" }, { role: "child", text: "хорошо" }, { role: "shyraq", text: "Класс! Во что ты любишь играть?" }];
  const turn = scriptedTurn({ language: "ru", question: "да", history, facts });
  assert.match(turn.text, /Как там твой кот Барсик\?$/u, turn.text);
  const later = [...history, { role: "child", text: "да" }, { role: "shyraq", text: turn.text }];
  assert.doesNotMatch(scriptedTurn({ language: "ru", question: "ага", history: later, facts }).text, /Барсик/u, "asked once");
  assert.doesNotMatch(scriptedTurn({ language: "ru", question: "у меня есть кот барсик", history, facts }).text, /Как там/u, "not when the child is talking about it");
  assert.match(scriptedTurn({ language: "kk", question: "иә", history, facts: [{ kind: "pet", value: "мысық Мырза", say: "Мырза атты мысығың" }] }).text, /Мырза атты мысығың қалай\?/u);
  assert.match(scriptedTurn({ language: "en", question: "yes", history, facts: [{ kind: "pet", value: "dog Rex", say: "your dog Rex" }] }).text, /How is your dog Rex\?/u);
});

test("riddles, fun facts and games: 10+ per language, short, and the riddle is checked when the child answers", () => {
  for (const language of ["ru", "kk", "en"]) {
    assert.ok(RIDDLES[language].length >= 10 && FUN_FACTS[language].length >= 10, language);
    assert.ok(TOPICS[language].length >= 10, language);
    // A topic reaction and its question make one reply of two sentences.
    for (const topic of TOPICS[language]) for (const line of [...topic.reactions, ...topic.questions]) assert.equal(sentences(line).length, 1, line);
    for (const riddle of RIDDLES[language]) {
      assert.ok(sentences(riddle.q).length <= 2 && /\?$/u.test(riddle.q), riddle.q);
      assert.ok(riddle.a.length && riddle.answer, riddle.q);
    }
    for (const fact of FUN_FACTS[language]) assert.equal(sentences(fact).length, 1, fact);
    for (const line of [...GAMES[language].imagine, ...GAMES[language].rhymes.map(r => r.q)]) assert.ok(sentences(line).length <= 2, line);
  }
  const asked = scriptedTurn({ language: "ru", question: "загадай загадку" });
  const riddle = RIDDLES.ru.find(r => r.q === asked.text);
  assert.ok(riddle, asked.text);
  assert.equal(asked.mood, "curious");
  const history = [{ role: "child", text: "загадай загадку" }, { role: "shyraq", text: asked.text }];
  const right = scriptedTurn({ language: "ru", question: riddle.answer, history });
  assert.match(right.text, /Правильно|Верно/u);
  assert.equal(right.mood, "proud");
  assert.match(scriptedTurn({ language: "ru", question: "не знаю", history }).text, new RegExp("(Ответ: |Это |простая: )" + riddle.answer));
  assert.doesNotMatch(scriptedTurn({ language: "ru", question: "сегодня мы с мамой ходили в парк", history }).text, /Ответ:/u, "changing the subject is not a wrong answer");
  assert.match(scriptedTurn({ language: "kk", question: "жұмбақ айтшы" }).text, /Жұмбақ/u);
  const fact = scriptedTurn({ language: "en", question: "tell me a fun fact" });
  assert.ok(FUN_FACTS.en.some(line => fact.text.startsWith(line)), fact.text);
  assert.equal(fact.mood, "excited");
});

test("a scripted talk of ten turns never starts two replies the same way and brings topics, facts and games", () => {
  for (const [language, said] of [
    ["ru", ["привет", "хорошо", "у меня есть собака", "да", "я люблю пиццу", "нет", "ага", "сегодня был снег", "да", "угу"]],
    ["kk", ["сәлем", "жақсы", "менің итім бар", "иә", "мен пиццаны жақсы көремін", "жоқ", "иә", "бүгін қар жауды", "иә", "жақсы"]],
    ["en", ["hi", "good", "i have a dog", "yes", "i love pizza", "no", "yeah", "today it snowed", "yes", "ok"]],
  ]) {
    const history = [];
    let facts = [];
    const openers = [];
    const moods = new Set();
    for (const question of said) {
      facts = mergeFacts(facts, extractFacts(question, language));
      const reply = scriptedTurn({ language, question, history, facts });
      assert.ok(VOICE_MOODS.includes(reply.mood));
      assert.ok(sentences(reply.text).length <= 2, reply.text);
      moods.add(reply.mood);
      openers.push(openerOf(reply.text, 1));
      history.push({ role: "child", text: question }, { role: "shyraq", text: reply.text });
    }
    const repeats = openers.filter((opener, i) => openers.indexOf(opener) !== i);
    assert.deepEqual(repeats, [], `${language}: ${history.filter(t => t.role === "shyraq").map(t => t.text).join(" | ")}`);
    assert.ok(moods.size >= 3, language + ": " + [...moods].join(","));
    const all = history.filter(t => t.role === "shyraq").map(t => t.text).join(" ");
    assert.ok(RIDDLES[language].some(r => all.includes(r.q)) || FUN_FACTS[language].some(f => all.includes(f)) ||
      [...GAMES[language].imagine, ...GAMES[language].rhymes.map(r => r.q)].some(g => all.includes(g)), language + " brings something of his own: " + all);
  }
});

test("Russian lines never use a past-tense 'ты' verb (the child's gender is unknown)", () => {
  const lines = [...TOPICS.ru.flatMap(t => [...t.reactions, ...t.questions]), ...RIDDLES.ru.map(r => r.q), ...FUN_FACTS.ru, ...GAMES.ru.imagine,
    ...GAMES.ru.rhymes.map(r => r.q)];
  for (const line of lines) assert.doesNotMatch(line, /(?<!\p{L})ты (\p{L}+ )?\p{L}+(ал|ял|ил|ел|ул|ыл)(а|и)?(?!\p{L})/u, line);
  for (const line of lines) assert.doesNotMatch(line, /картин|рисун|иллюстрац/u, line);
});

// Owner review 2026-12-10: "иногда Шырак не договаривает свои слова". shortReply used to cut a
// long reply at 240 characters in the middle of a sentence and add "…"; spokenReply could drop the
// closing question. Now text is trimmed only between sentences.
test("a spoken reply is trimmed only between sentences and keeps its closing question", () => {
  const first = "Знаешь, у осьминога целых три сердца, а ещё голубая кровь, и он умеет менять цвет, когда прячется среди камней на дне моря.";
  const middle = "Он очень умный и умеет открывать банки, если внутри лежит что-нибудь вкусное, например маленький краб или ракушка.";
  const question = "А какое морское животное нравится тебе больше всех?";
  const said = spokenReply([first, middle, question].join(" "));
  assert.ok(said.endsWith(question), "the question stays: " + said);
  for (const sentence of sentences(said)) assert.ok([first, middle, question].includes(sentence), "only whole sentences: " + sentence);
  // Two sentences over the budget: the one before the question goes, the question stays whole.
  assert.equal(trimSpoken(first + " " + middle + " " + question, { keepQuestion: true, chars: 120 }), question);
  // Without a question the first whole sentence stays; nothing ends in "…".
  const plain = shortReply(first + " " + middle + " " + first);
  assert.ok(sentences(plain).every(sentence => [first, middle].includes(sentence)), plain);
  assert.doesNotMatch(plain, /…$/u);
  // A sentence longer than SENTENCE_CHARS is cut at a clause boundary and closed with a full stop.
  const runaway = Array.from({ length: 12 }, (_, i) => `часть номер ${i + 1}`).join(", ") + ", и ещё много-много слов про огонёк " + "и лес ".repeat(30) + "конец.";
  assert.ok(runaway.length > SENTENCE_CHARS);
  const cut = shortReply(runaway);
  assert.ok(cut.length <= 241 && /[.…]$/u.test(cut), cut);
  assert.match(cut, /часть номер 12\.$/u, "cut after a whole clause, never inside a word");
});

test("completeSentences drops an unfinished tail, so a cut reply is never said to the middle of a word", () => {
  assert.equal(completeSentences("Барсик, какое имя! Наверное, он любит спать на бата"), "Барсик, какое имя!");
  assert.equal(completeSentences("Привет! Как дела?"), "Привет! Как дела?");
  assert.equal(completeSentences("Half a sen"), "");
});

test("a page quote is said whole, not cut at a fixed length", () => {
  const page = "Жил-был дед, и посадил он однажды весной в своём огороде маленькое зёрнышко репки, поливал его каждое утро тёплой водой из колодца, а вечером рассказывал ему сказки про солнце и дождь.";
  const reply = scriptedReply({ language: "ru", question: "что тут написано", page });
  assert.ok(reply.includes("поливал его каждое утро тёплой водой"), reply);
  assert.doesNotMatch(reply, /…/u);
});

test("short answers, corrections and reasons keep the same subject without the language model", () => {
  const chat = (language, opening, turns) => {
    const history = [{ role: "shyraq", text: opening }];
    for (const [question, expected] of turns) {
      const { text } = scriptedTurn({ language, question, history: history.slice(-6) });
      assert.match(text, expected, question + " → " + text);
      assert.ok(childSafe(text) && sentences(text).length <= 2);
      history.push({ role: "child", text: question }, { role: "shyraq", text });
    }
  };
  chat("ru", "Как тебе книжка?", [
    ["Мне понравилась лиса", /Лиса/], ["Потому что она хитрая", /Хитрость/], ["Я бы помог ей", /добрый поступок/],
  ]);
  chat("ru", "Как тебе книжка?", [["Мне не понравилась лиса", /изменить/]]);
  chat("ru", "Какой твой любимый цвет?", [["синий", /неба/], ["Нет, красный", /клубник/]]);
  chat("kk", "Қалың қалай?", [
    ["Жақсы", /қуантты/], ["Мысығыммен ойнадым", /мысық/], ["Жоқ, ол допты жақсы көреді", /Доп/], ["Мысығым", /жылдамдық/],
  ]);
  chat("kk", "Қай түсті жақсы көресің?", [["көк", /аспан/], ["Көк емес, жасыл", /жапырақ/]]);
  chat("en", "How are you today?", [
    ["Great", /smile/], ["I made a dragon", /dragon/], ["No, it's a paper dragon", /paper/], ["a cave instead", /cave/],
  ]);
  chat("en", "What’s your favourite colour?", [["blue", /sky/], ["I meant red", /strawberry/]]);
  chat("en", "Do you want to tell me what happened?", [["no", /stay here/]]);
  chat("en", "How are you?", [["not very good", /here with you/], ["no", /stay here/]]);
  chat("ru", "Во что интереснее играть, в прятки или в догонялки?", [["в прятки", /спрятать/]]);
  chat("ru", "Какой твой любимый цвет?", [["не люблю красный", /вкусы/]]);
  chat("ru", "Что тебе нравится?", [["Хочу поговорить о футболе", /ворота/]]);
});

test("a new detail in a short answer survives an earlier sentence starting with the same pronoun", () => {
  const history = [{ role: "shyraq", text: "Я люблю книги. А ты?" }];
  assert.equal(avoidRepeatedOpener("Я выбираю зелёный. А ты?", history, "ru"), "Я выбираю зелёный. А ты?");
});

test("all ten everyday questions in each language stay on topic for short answers and 'and you?'", () => {
  for (const [language, back, answers, themes] of [
    ["ru", "А ты?", ["концерт", "панда", "шахматы", "плов", "белый", "про волшебников", "плавать", "пилотом", "подарок", "осень"],
      [/момент/, /животное/, /сыграю/, /блюдо/, /огонёк/, /сказку/, /выходные/, /рабочий/, /радость/, /время года/]],
    ["kk", "Өзің ше?", ["концерт", "панда", "шахмат", "алма", "ақ", "сиқыршылар туралы", "жүзу", "ұшқыш", "сыйлық", "күз"],
      [/сәт/, /жануар/, /ойнайын/, /тағам/, /түсті/, /ертегіні/, /демалыст/, /жұмыстағы/i, /қуанышыңды/, /мезгілді/]],
    ["en", "And you?", ["a concert", "panda", "chess", "soup", "white", "about wizards", "swimming", "a pilot", "a gift", "autumn"],
      [/again/, /animal/, /play/, /share/, /flame/, /story/, /weekend/, /job/, /smiling/, /season/]],
  ]) {
    const own = new Set();
    for (const [seed, question] of answers.entries()) {
      const text = nextQuestion(language, { seed });
      const history = [{ role: "shyraq", text }];
      const next = scriptedTurn({ language, history, question }).text;
      assert.match(next, themes[seed], [language, text, next].join(" "));
      const mine = scriptedTurn({ language, history, question: back }).text;
      assert.doesNotMatch(mine, /\?/u, mine);
      for (const line of [next, mine]) assert.ok(childSafe(line) && sentences(line).length <= 2, line);
      own.add(mine);
    }
    assert.equal(own.size, answers.length, language);
  }
});

test("a refusal is respected, a short confirmation is not a favourite food, and clarifications change the follow-up", () => {
  for (const [language, refusal, book, food, yes, own] of [
    ["ru", "Не хочу отвечать", "Как тебе книжка?", "Какая у тебя любимая еда?", "да", /булоч/],
    ["kk", "Мен жауап бергім келмейді", "Кітап саған ұнай ма?", "Сенің сүйікті тағамың не?", "иә", /бауырсақ/],
    ["en", "No, thanks", "Do you like the book?", "What's your favourite food?", "yes", /bread/],
  ]) {
    const leave = scriptedTurn({ language, question: refusal, history: [{ role: "shyraq", text: book }] });
    assert.equal(leave.mood, "calm");
    assert.doesNotMatch(leave.text, /\?/u);
    const history = [{ role: "shyraq", text: food }];
    const first = scriptedTurn({ language, question: "ok", history });
    assert.match(first.text, /первым|Алдымен|first/);
    history.push({ role: "child", text: "ok" }, { role: "shyraq", text: first.text });
    assert.match(scriptedTurn({ language, question: yes, history }).text, own);
  }
  for (const [language, text, question, result] of [
    ["ru", "Кем ты хочешь стать, когда вырастешь?", "врачом", /мишке/],
    ["kk", "Үлкен болғанда кім болғың келеді?", "дәрігер", /қонжық/],
    ["en", "What do you want to be when you grow up?", "a firefighter", /ladder/],
    ["kk", "Бүгін сені не қуантты?", "менің итім бар", /Иттің/],
    ["en", "How are you?", "Fine, and you?", /together/],
    ["kk", "Қалың қалай?", "Жақсы, өзің қалай?", /Бірге/],
  ]) assert.match(scriptedReply({ language, question, history: [{ role: "shyraq", text }] }), result);
});
