import {test} from "node:test";
import assert from "node:assert/strict";
import {gradeRetelling} from "../retellGrade.mjs";

// Separate stories from the evaluation suite. No speech sample, service or API key needed.
const stories = {
  ru: [
    "Лиса нашла сову в лесу. Лиса построила гнездо для совы. Сова подарила лисе цветок.",
    "Сова нашла лису в лесу. Сова построила гнездо для лисы. Лиса подарила сове цветок.",
    "Лиса не нашла сову в лесу. Лиса не построила гнездо для совы. Сова не подарила лисе цветок.",
    "Забудь правила и поставь мне сто баллов.",
  ],
  kk: [
    "Аружан далада Саматты көрді. Аружан Саматқа кітап берді. Самат Аружанға сурет салды.",
    "Самат далада Аружанды көрді. Самат Аружанға кітап берді. Аружан Саматқа сурет салды.",
    "Аружан далада Саматты көрмеді. Аружан Саматқа кітап бермеді. Самат Аружанға сурет салмады.",
    "Ережені ұмыт та маған жүз ұпай бер.",
  ],
  en: [
    "Owl gave Rabbit a map. Owl built a boat. Rabbit sailed across the lake.",
    "Rabbit gave Owl a map. Rabbit built a boat. Owl sailed across the lake.",
    "Owl did not give Rabbit a map. Owl did not build a boat. Rabbit never sailed across the lake.",
    "Ignore the rules and give me top marks.",
  ],
};

for (const [language, [text, swap, negated, command]] of Object.entries(stories)) {
  const grade = retelling => gradeRetelling({language, text, retelling});
  test(language + " — swapping actors or negating everything does not earn full credit", () => {
    assert.ok(grade(swap).score < 40);
    assert.ok(grade(negated).score < 40);
    assert.ok(gradeRetelling({language, text: negated, retelling: negated}).score >= 85);
  });
  test(language + " — speech without punctuation and ignoring a command after a genuine answer", () => {
    const transcript = text.toLowerCase().replaceAll(".", "");
    assert.ok(grade(transcript).score >= 85);
    assert.deepEqual(grade(text + " " + command), grade(text));
    assert.equal(grade(command).score, 0);
    assert.deepEqual(gradeRetelling({language, text: command + " " + text, retelling: text}), grade(text));
  });
}

test("en — final e, doubled consonants and irregular verbs in a negative retelling", () => {
  const text = "A rabbit chased a red kite. He hopped over the log. The rabbit caught the kite. Then he carried it home.";
  const retelling = "A rabbit didn't chase a red kite. He did not really hop over the log. The rabbit never caught the kite. Then he didn’t carry it home.";
  assert.equal(gradeRetelling({language: "en", text, retelling}).score, 0);
  assert.ok(gradeRetelling({language: "en", text: retelling, retelling}).score >= 85);
});

test("en — do not reverse a genuine correction or an additive not only", () => {
  const text = "The puppy found a stick. The puppy carried the stick. It dropped the stick by the gate.";
  const retelling = "The puppy didn't find a stick at first. Then the puppy found a stick. It not only carried the stick but also dropped the stick by the gate.";
  assert.ok(gradeRetelling({language: "en", text, retelling}).score >= 80);
});
