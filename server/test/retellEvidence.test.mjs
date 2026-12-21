import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEvidence } from "../retellEvidence.mjs";

const entry = (source, evidence, coverage = "full") => ({ point: source, source, evidence, coverage, importance: 2 });
const group = (language, rows, extra = {}) => validateEvidence({
  text: rows.map(r => r?.source).join(". "),
  retelling: rows.map(r => r?.evidence).join(". "),
  language, points: rows, ...extra,
});
const scores = rows => rows.map(r => r.coverage);

test("only contiguous, whole-word quotations can earn credit, and no transcript gets returned", () => {
  const rows = [
    entry("She saw a fox", "She saw a fox"),
    entry("Tim won the race", "Tim won the race"),
    entry("They got home", "They ran home", "partial"),
    entry("The rain stopped", "The rain finally stopped"),
    entry("They played games", "games"),
  ];
  const result = group("en", rows, {retelling: "She saw a foxhound. Tim won the race. THEY  ran home. The rain stopped. They played games."});
  assert.deepEqual(scores(result), ["none", "full", "partial", "none", "none"]);
  assert.deepEqual(result[2], {point: "They got home", coverage: "partial", importance: 2});
});

test("invalid story quotes never become hints, even when the child repeated them", () => {
  const rows = [entry("Ол себетті алды", "Ол себетті алды"), entry("Қасқыр ән айтты", "Қасқыр ән айтты"),
    entry("Кітап жерде жатты", "Кітап жерде жатты", "none")];
  const result = group("kk", rows, {text: "Ол себетті алды. Кітап жерде жатты."});
  assert.deepEqual(scores(result), ["full", "none"]);
  assert.equal(group("kk", rows, {text: "Ол себетті алдым. Қасқыр ан айтты."}), null);
  assert.equal(group("kk", [rows[0], rows[1]]), null);
  assert.equal(group("kk", [rows[0], rows[1], {...rows[2], importance: 100}]), null);
  assert.equal(group("kk", [rows[0], rows[1], null]), null);
});

for (const [language, source, paraphrase, negative, clipped, swap] of [
  ["ru", "Мира спасла котёнка", "Мира выручила котика", "Мира не спасла котёнка", "спасла котёнка", "Котёнок спас Миру"],
  ["kk", "Мира мысықты құтқарды", "Мира марғауға көмектесті", "Мира мысықты құтқармады", "Мира мысықты", "Мысық Мираны құтқарды"],
  ["en", "Mira saved the kitten", "She rescued the cat", "Mira didn’t save the kitten", "save the kitten", "The kitten saved Mira"],
]) {
  test(language + " retains a paraphrase and genuine negative, rejects contradictions and switched roles", () => {
    const rows = [entry(source, paraphrase), entry(source, negative), entry(source, swap), entry(negative, negative),
      entry(source, paraphrase, "contradiction"), entry(source, "")];
    assert.deepEqual(scores(group(language, rows)), ["full", "none", "none", "full", "none", "none"]);
  });
  test(language + " does not reward a quote cut out of a negated action", () => {
    const rows = [entry(source, clipped), entry(source, "hum", "none"), entry(source, "", "none")];
    assert.equal(group(language, rows, {retelling: negative})[0].coverage, "none");
  });
}

test("equivalent descriptions can use opposite predicates and different polarity", () => {
  const variants = [
    ["en", "The pages stayed dry", "The pages didn't get wet", "Every page got soaked"],
    ["ru", "Листы остались сухими", "Страницы не намокли", "Все листы промокли"],
    ["kk", "Кітаптар құрғақ қалды", "Кітаптарға су тимеген", "Кітаптар су болып қалды"],
  ];
  for (const [language, source, right, wrong] of variants) {
    const rows = [entry(source, right), entry(source, wrong), entry(right, source)];
    assert.deepEqual(scores(group(language, rows)), ["full", "none", "full"], language);
  }
});

test("distinguishes the chosen item from an alternative, including when the model cites its own invention", () => {
  for (const [language, source, correct, wrong] of [
    ["ru", "Тимур выбрал загадки", "Тимур взял сборник загадок", "Тимур выбрал сказку"],
    ["kk", "Темір жұмбақтарды таңдады", "Темір жұмбақтар жинағын алды", "Темір ертегіні таңдады"],
    ["en", "Timur chose the riddles", "He picked a riddle book", "Timur chose a storybook"],
  ]) {
    const rows = [entry(source, correct), entry(source, wrong, "partial"), entry(source, source)];
    assert.deepEqual(scores(group(language, rows, {retelling: correct + ". " + wrong})), ["full", "none", "none"], language);
  }
});

test("a different named actor changes the claim, a pronoun or passive rendering need not", () => {
  const rows = [entry("Mira opened the gate", "Ali opened the gate"), entry("Mira opened the gate", "She opened the gate"),
    entry("Mira saved the kitten", "The kitten was saved by Mira")];
  const result = group("en", rows, {text: "Ali came. Mira opened the gate. Mira saved the kitten. She went home."});
  assert.deepEqual(scores(result), ["none", "full", "full"]);
});

test("Russian word order can change without changing roles, even when a different clause has a negative", () => {
  const source = "Мира спасла котёнка";
  const rows = [entry(source, "Котёнка спасла Мира"), entry(source, "спасти котёнка"), entry(source, "Мира спасла котёнка")];
  const retelling = "Котёнка спасла Мира. Она не могла спасти котёнка. Мира спасла котёнка, а птицу не нашла.";
  assert.deepEqual(scores(group("ru", rows, {retelling})), ["full", "none", "full"]);
});

test("Kazakh affirmative future and negative past have distinct roots", () => {
  const rows = [entry("Мира жолды табады", "Мира жолды тапты"), entry("Мира жолды табады", "Мира жолды таппады"),
    entry("Мира жолды тапты", "Мира жолды тапқан")];
  assert.deepEqual(scores(group("kk", rows)), ["full", "none", "full"]);
});

test("KK: an omitted prohibition and an identical refuting clause cannot earn credit", () => {
  const source = "Мира кітап алуға рұқсат берді";
  const retelling = "Мира кітап алуға тыйым салды. Серік допты алды.";
  const rows = [entry(source, "Мира кітап алуға"), entry("Серік бірінші келді", "Серік допты алды"),
    entry("Серік кітапты алды", "Серік допты алды", "contradiction")];
  assert.deepEqual(scores(group("kk", rows, {retelling})), ["none", "none", "none"]);
});
