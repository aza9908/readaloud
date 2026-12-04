import { test } from "node:test";
import assert from "node:assert/strict";
import { childSafe, fitForChild, scriptedReply, sentenceAbout, sentences, shortReply } from "../server/shyraq-talk.mjs";

const count = text => sentences(text).length;
const book = { title: "Репка", page: "Посадил дед репку. Выросла репка большая-пребольшая. Пошёл дед репку тянуть." };

test("scripted replies answer about the book, in the book's language, in at most two sentences", () => {
  const ru = question => scriptedReply({ language: "ru", question, ...book });
  assert.match(ru("Привет!"), /Шырақ|разберёмся/u);
  assert.match(ru("о чём эта книга?"), /«Репка»/u);
  assert.match(ru("что делает дед?"), /Посадил дед репку|Пошёл дед репку тянуть/u);
  assert.match(ru("что будет дальше?"), /следующей странице/u);
  assert.match(ru("мне трудно, не получается"), /сильнее|здорово/u);
  assert.match(scriptedReply({ language: "ru", question: "что значит это слово?", word: "пребольшая" }), /«пребольшая»/u);
  assert.match(scriptedReply({ language: "ru", question: "что на картинке?", scene: "дед тянет репку" }), /дед тянет репку/u);
  assert.match(ru("сколько будет два плюс два"), /Репка|репку|книге/u, "off-topic turns back to the page");
  for (const question of ["Привет!", "о чём эта книга?", "что делает дед?", "почему дед тянет?", "сколько будет два плюс два", "спасибо"]) {
    assert.ok(count(ru(question)) <= 2, question + " -> " + ru(question));
  }
  const kk = scriptedReply({ language: "kk", question: "Сәлем!", title: "Шалқан" });
  assert.match(kk, /Сәлем/u);
  const en = scriptedReply({ language: "en", question: "what is this book about?", title: "The Turnip", page: "Grandpa planted a turnip." });
  assert.match(en, /"The Turnip"/u);
  assert.match(en, /Grandpa planted a turnip/u);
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
  assert.match(fitForChild("", { language: "ru", question: "что дальше" }), /следующей странице/u);
});

test("silence gives a 'did not hear' hint and the page sentence follows the question's words", () => {
  assert.match(scriptedReply({ language: "ru", question: "   " }), /не расслышал/u);
  assert.match(scriptedReply({ language: "en", question: "..." }), /didn't catch/u);
  assert.equal(sentenceAbout(book.page, "почему репка выросла большая?"), "Выросла репка большая-пребольшая.");
  assert.equal(sentenceAbout(book.page, "что делает кошка?"), "Посадил дед репку.");
  assert.equal(sentenceAbout("", "что"), "");
});
