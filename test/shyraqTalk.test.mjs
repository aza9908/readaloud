import { test } from "node:test";
import assert from "node:assert/strict";
import { childSafe, fitForChild, nextQuestion, scriptedReply, sentenceAbout, sentences, shortReply, spokenReply } from "../server/shyraq-talk.mjs";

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
  assert.ok(shortReply("а".repeat(300) + ". Второе.").length <= 241);
  assert.match(fitForChild("", { language: "ru", question: "что дальше", ...book }), /следующей странице/u);
});

test("silence gives a 'did not hear' hint and the page sentence follows the question's words", () => {
  assert.match(scriptedReply({ language: "ru", question: "   " }), /не расслышал/u);
  assert.match(scriptedReply({ language: "en", question: "..." }), /didn't catch/u);
  assert.equal(sentenceAbout(book.page, "почему репка выросла большая?"), "Выросла репка большая-пребольшая.");
  assert.equal(sentenceAbout(book.page, "что делает кошка?"), "Посадил дед репку.");
  assert.equal(sentenceAbout("", "что"), "");
});
