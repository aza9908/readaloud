import test from "node:test";
import assert from "node:assert/strict";
import { topics, topicNumber } from "../editorialTopics.mjs";
import { childSafe, sentences } from "../shyraq-talk.mjs";
import { topicFallback } from "../topicFallback.mjs";

for (const language of ["ru", "kk", "en"]) {
  test(language + " has a distinct answer and follow-up for every public topic", () => {
    const all = new Set();
    for (const [index, [title]] of topics.entries()) {
      const pair = topicFallback(language, index);
      assert.ok(pair, title);
      for (const line of [pair.answer, pair.more]) {
        assert.ok(childSafe(line), line);
        assert.ok(line.length <= 220 && line.length >= 20, line);
        assert.ok(sentences(line).length <= 2, line);
        assert.match(line, /[.!?]$/u);
        assert.doesNotMatch(line, language === "en" ? /\p{Script=Cyrillic}/u : /[A-Za-z]/u);
        assert.ok(!all.has(line), line);
        all.add(line);
      }
    }
    assert.equal(all.size, topics.length * 2);
  });
}

test("offline topics match the question and never incorporate free text", () => {
  for (const [language,question,word] of [
    ["ru","Почему небо голубое?","свет"],
    ["kk","Кемпірқосақ қалай пайда болады?","сәуле"],
    ["en","How do bees make honey?","nectar"],
  ]) {
    const index = topicNumber(question + " PRIVATE_CANARY");
    const pair = topicFallback(language, index);
    assert.ok(pair.answer.includes(word));
    assert.ok(!JSON.stringify(pair).includes("CANARY"));
    pair.answer = "modified";
    assert.ok(topicFallback(language,index).answer.includes(word));
  }
});

test("unknown topics and unsupported languages have no fallback", () => {
  for (const index of [NaN, 0.5, -1, topics.length, "0", null, ["0"], "__proto__"]) {
    assert.equal(topicFallback("ru", index), null);
  }
  for (const language of ["fr", "__proto__", ["en"], null]) {
    assert.equal(topicFallback(language, 0), null);
  }
});
