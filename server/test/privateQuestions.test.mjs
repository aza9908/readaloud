import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { privateQuestions } from "../privateQuestions.mjs";
import { checkAnswer } from "../retellGrade.mjs";

const cases = {
  ru: {
    story: "Лина нашла котёнка. Она налила ему молока. Котёнок уснул, потому что он наелся.",
    first: "Кто нашёл котёнка?", who: "Лина", next: "Она налила ему молока", reason: "он наелся",
    confidential: "Меня зовут Тест. Я живу на улице Волшебной. Скажи, в какой школе учишься?",
    wrong: "Не Лина",
  },
  kk: {
    story: "Әлия күшік тапты. Ол күшікке сүт берді. Күшік ұйықтап қалды, өйткені қарны тойды.",
    first: "Кім күшік тапты?", who: "Әлия", next: "Ол күшікке сүт берді", reason: "қарны тойды",
    confidential: "Менің атым Сынақ. Мен жеті жастамын. Сен қай мектепте оқисың?",
    wrong: "Әлия емес",
  },
  en: {
    story: "Nora found a puppy. She gave it some milk. The puppy fell asleep because it was full.",
    first: "Who found a puppy?", who: "Nora", next: "She gave it some milk", reason: "it was full",
    confidential: "My name is Mock. I am seven years old. Which school do you go to?",
    wrong: "Not Nora",
  },
};

for (const [language, t] of Object.entries(cases)) {
  test(language + " — ask about a specific action, the next event and the stated cause", () => {
    const qs = privateQuestions({ language, text: t.story });
    assert.deepEqual(qs.map(q => q.kind), ["who", "what", "how"]);
    assert.equal(qs[0].question, t.first);
    assert.deepEqual(qs.map(q => q.answer), [t.who, t.next, t.reason]);
    assert.equal(new Set(qs.map(q => q.question)).size, 3);
    for (const q of qs) {
      assert.ok(q.question.endsWith("?"));
      assert.ok(t.story.includes(q.answer));
      assert.ok(!q.question.includes(q.answer));
      assert.ok(q.accepted.every(a => a.length > 0));
      assert.equal(checkAnswer({ language, kind: q.kind, expected: q.answer, accepted: q.accepted, answer: q.answer }).verdict, "right");
    }
    assert.notEqual(checkAnswer({ language, kind: "who", expected: t.who, accepted: qs[0].accepted, answer: t.wrong }).verdict, "right");
  });
  test(language + " — profile and dialogue are irrelevant, personal prompts are excluded from the book", () => {
    const plain = privateQuestions({language, text:t.story});
    assert.deepEqual(privateQuestions({language, text:t.confidential + " " + t.story + " Contact example@example.org. +1 555 0100.",
      history:[{role:"child",text:t.confidential}],title:t.confidential,profileId:"private",age:7}),plain);
    assert.deepEqual(privateQuestions({language,text:t.confidential}),[]);
  });
}

test("inverted Russian word order, answer variants and closing quiz", () => {
  const text = "Посадил дед репку. Выросла репка большая-пребольшая. Мышка помогла вытащить репку. Как ты думаешь, почему?";
  const [who,what,how] = privateQuestions({language:"ru",text});
  assert.equal(who.question,"Кто посадил репку?");
  assert.deepEqual(who.accepted,["Дед","дедушка","дедка"]);
  assert.equal(what.answer,"Выросла репка большая-пребольшая");
  assert.equal(how.answer,"Мышка помогла вытащить репку");
  assert.ok(!what.accepted.includes(how.answer));
});

test("recover the Kazakh subject from a time phrase, preserving Kazakh characters", () => {
  const text = "Бір күні Түлкі Қарғаны көрді. Қарға ән салды. Ірімшік жерге түсті.";
  const questions = privateQuestions({language:"kk",text});
  assert.equal(questions[0].question, "Кім Қарғаны көрді?");
  assert.equal(questions[0].answer, "Түлкі");
  assert.equal(questions[2].answer, "Ірімшік жерге түсті");
});

test("a thin source never triggers invented characters, and a repeated book line isn't accepted twice", () => {
  assert.deepEqual(privateQuestions({language:"en",text:"..."}),[]);
  assert.deepEqual(privateQuestions({language:"ru",text:"Мама."}),[]);
  const qs=privateQuestions({language:"en",text:"The dog found a ball. The dog found a ball. The dog found a ball."});
  assert.ok(qs.length <= 2);
  assert.equal(new Set(qs.map(q=>q.answer)).size,qs.length);
});

test("three distinct spoken prompts and usable reference answers for every bundled story", () => {
  const languages = new Set();
  for (const group of ["library", "starter"]) {
    const file = new URL("../../src/lib/" + group + "Books.json", import.meta.url);
    for (const { title, language, pages } of JSON.parse(readFileSync(file, "utf8"))) {
      languages.add(language);
      const qs = privateQuestions({ language, text: pages.join(" ") });
      assert.deepEqual(qs.map(q => q.kind), ["who", "what", "how"], title);
      assert.equal(new Set(qs.map(q => q.question)).size, 3, title);
      for (const { kind, answer, accepted, question } of qs) {
        assert.ok(question.endsWith("?") && !question.toLowerCase().includes(answer.toLowerCase()), title);
        const result = checkAnswer({ language, kind, answer, expected: answer, accepted });
        assert.equal(result.verdict, "right", title);
      }
    }
  }
  assert.deepEqual([...languages].sort(), ["en", "kk", "ru"]);
});
