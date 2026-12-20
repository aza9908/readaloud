import assert from "node:assert/strict";
import { test } from "node:test";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

function page(text) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(text.split(" "));
  return cursor;
}

const fable = "Лебедь, Щука и Рак. Когда в товарищах согласья нет, На лад их дело не пойдёт, И выйдет из него не дело, только мука.";

test("Krylov • a revised preposition in a decided line cannot steal a word or grant an extra point", () => {
  for (const [first, last, skipped] of [
    ["когда в товарищах согласья нет", "когда товарищах согласья нет", []],
    ["когда товарищах согласья нет", "когда в товарищах согласья нет", [5]],
  ]) {
    const c = page(fable);
    c.confirm("лебедь щука и рак");
    const partial = c.confirm(first, false, true);
    assert.deepEqual(partial.skipped, skipped);
    assert.equal(partial.matched, 5 - skipped.length);
    assert.equal(c.wordAt(c.cursor), "На");
    const end = c.confirm(last + " на лад их дело не пойдет");
    assert.deepEqual(end.skipped, []);
    assert.deepEqual(end.recovered, []);
    assert.equal(end.matched, 6);
    assert.equal(end.advanced, 6);
    assert.equal(c.wordAt(c.cursor), "И");
  }
});

test("Krylov • a verse expansion holds for a correction, then preserves only an unambiguous final run", () => {
  const heard = "когда товарищах согласия нет на лад их дело не пойдет";
  const c = page(fable);
  c.seek(4);
  const partial = c.confirm("когда товарищах согласия нет", false, true);
  assert.deepEqual(partial.skipped, [5]);
  assert.equal(c.cursor, 7);
  const final = c.confirm(heard);
  assert.deepEqual(final.skipped, [7]);
  assert.equal(final.matched, 7);
  assert.equal(c.wordAt(c.cursor), "И");
  for (const [text, spoken] of [
    [fable, "когда в товарищах согласия нет на"],
    [fable, "когда в товарищах [unk] нет на лад"],
    [fable, "когда в товарищах согласны нет на лад"],
    [fable + " Нет на лад.", "когда в товарищах согласия нет на лад"],
  ]) {
    const blocked = page(text);
    blocked.seek(4);
    assert.equal(blocked.confirm(spoken).advanced, 3, spoken);
  }
});

test("a short word inserted only at the endpoint after two-window agreement earns no credit", () => {
  for (const [line, partial] of [
    ["он был дома один давно", "он дома один"],
    ["it was small and shiny", "it small and"],
    ["ол мен үшін келді ғой", "ол үшін келді"],
    ["up the tiny chair was just right", "up tiny chair"],
  ]) {
    const c = page(line);
    const first = c.confirm(partial, false, true);
    assert.equal(first.matched, 1);
    const end = c.confirm(line);
    assert.deepEqual(end.skipped, [1], line);
    assert.equal(end.matched + first.matched, c.length - 1);
    assert.ok(c.isPageComplete);
    c.seek(1);
    assert.equal(c.confirm(line.split(" ")[1]).matched, 1, "fresh speech can earn the word");
  }
});

test("an unconfirmed guess, ambiguous repeat or changed prefix still permits correction", () => {
  for (const [line, partial, stable] of [
    ["он был дома один давно", "он дома один", false],
    ["the tiny chair was ready", "tiny chair", true],
    ["it was small and shiny", "it small", true],
    ["it was very very cold", "it very very", true],
    ["it was small and small again", "it small and", true],
    ["он кот дома один", "он дома один", true],
    ["it was small and shiny", "it small and blue", true],
    ["он был дома один", "он дома 1", true],
  ]) {
    const c = page(line);
    const first = c.confirm(partial, false, stable);
    const end = c.confirm(line);
    assert.deepEqual(end.skipped, [], line);
    assert.equal(first.matched + end.matched, c.length, line);
  }
});

test("correction before the final or on a new attempt retains full credit", () => {
  for (const restart of [true, false]) {
    const c = page("it was small and shiny");
    c.confirm("it small and", false, true);
    if (restart) c.beginRecognition();
    const corrected = c.confirm(restart ? "was small and shiny" : "it was small and shiny", restart, true);
    assert.equal(corrected.matched, 4);
    assert.deepEqual(corrected.skipped, []);
    if (!restart) assert.equal(c.confirm("it was small and shiny").matched, 0);
  }
});

test("prepended reading context and already skipped particles are never debited twice", () => {
  const c = page("it was small and shiny");
  c.confirm("it");
  c.confirm("it small and", false, true);
  const corrected = c.confirm("it was small and shiny");
  assert.equal(corrected.matched, 4);
  assert.deepEqual(corrected.skipped, []);
  const ru = page("мы не умеем плавать");
  const first = ru.confirm("мы умеем плавать", false, true);
  assert.deepEqual(first.skipped, [1]);
  assert.equal(first.matched, 3);
  const final = ru.confirm("мы не умеем плавать");
  assert.deepEqual(final.skipped, []);
  assert.equal(final.matched, 0);
});

test("Kazakh fragments require all letters and never purchase the following word", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["Достарының", "көмегімен", "келіпті"], 0, "kk");
  for (const prefix of ["достары", "достары ны", "достары нын", "достары [unk] ның"]) {
    assert.equal(c.ahead(prefix), 0);
    assert.equal(c.confirm(prefix, false).advanced, 0);
  }
  assert.equal(c.confirm("дос тары ның көмегі мен").matched, 2);
  assert.equal(c.cursor, 2);
  c.setPage(["Егерде", "білсең"], 0, "kk");
  assert.equal(c.confirm("егер де").matched, 1);
  c.setPage(["Егер", "де", "білсең"], 0, "kk");
  assert.equal(c.confirm("егерде").matched, 0);
  c.setPage(["Қарлығаш", "үйге"], 0, "kk");
  assert.equal(c.confirm("карлығаш").matched, 0);
  assert.equal(c.confirm("қарлығаш").matched, 1);
  assert.equal(c.awaitingRetry, false);
});

test("after a disputed Kazakh word, only a confirmed neighbouring pair restores the line", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["бір", "тұлпар", "мен", "жол", "білетін", "достарға", "кездеседі"], 0, "kk");
  assert.equal(c.ahead("бір тұлпармен жол білетін"), 1);
  assert.equal(c.confirm("бір тұлпармен жол", false, true).advanced, 1);
  const stable = c.confirm("бір тұлпармен жол білетін", false, true);
  assert.deepEqual(stable.skipped, [1, 2]);
  assert.equal(stable.matched, 2);
  const final = c.confirm("бір тұлпар мен жол білетін достарға кездеседі");
  assert.equal(final.matched, 2, "an endpoint revision does not pay the old gap");
  assert.equal(c.isPageComplete, true);
  c.setPage(["Шығайбай", "деген", "сараң", "бай"], 0, "kk");
  assert.equal(c.confirm("шайбай деген сараң", false).advanced, 0);
  const r = c.confirm("шайбай деген сараң бай");
  assert.equal(r.matched, 3);
  assert.deepEqual(r.skipped, [0]);
});

test("a Kazakh retry requires fresh voice evidence and no credit is given for noise or failed tries", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["Ағаларының", "үйі"], 0, "kk");
  for (let i = 0; i < 3; i++) assert.equal(c.confirm("[unk]").advanced, 0);
  assert.equal(c.confirm("[unk]", true, false, { voicedUnknown: true }).advanced, 0);
  assert.equal(c.awaitingRetry, true);
  assert.equal(c.confirm("[unk]").advanced, 0);
  const r = c.confirm("[unk]", true, false, { voicedUnknown: true });
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
  c.seek(0);
  assert.equal(c.confirm("ағалар ағаларының", true, false, { restarts: [1] }).matched, 1);
  assert.equal(c.cursor, 1);
});

test("Kazakh reading reacquires a unique three-word phrase across a lost boundary without awarding either missing word", () => {
  const c = new VerifiedReadingCursor();
  const start = ["Ер", "Төстік", "төмен", "түсіп", "бір", "тұлпар", "мен", "жол"];
  c.setPage(start, 0, "kk");
  assert.equal(c.confirm("Ер").matched, 1);
  assert.equal(c.ahead("түсіп бір тұлпар"), 1);
  assert.equal(c.confirm("түсіп бір", false, true).advanced, 0);
  assert.equal(c.confirm("түсіп бір тұлпар", false, false).advanced, 0);
  const taken = c.confirm("түсіп бір тұлпар", false, true);
  assert.deepEqual(taken.skipped, [1, 2]);
  assert.equal(taken.matched, 3);
  assert.equal(c.cursor, 6);
  const later = c.confirm("түсіп бір тұлпар мен жол");
  assert.equal(later.matched, 2);
  assert.deepEqual(later.skipped, []);
  assert.equal(c.cursor, start.length);

  c.setPage([...start, "түсіп", "бір", "тұлпар"], 0, "kk");
  c.confirm("Ер");
  assert.equal(c.confirm("түсіп бір тұлпар").advanced, 0, "repeated evidence");
  c.setPage(start, 1, "kk");
  assert.equal(c.confirm("түсіп бір тұлпар").advanced, 0, "no preceding speech");
  c.setPage(start, 0, "kk");
  c.confirm("Ер");
  assert.equal(c.confirm("түсі бір тұлпар").advanced, 0, "incomplete ending");
});

function started(language, line) {
  const c = new VerifiedReadingCursor();
  const words = line.split(" ");
  c.setPage(words, 0, language);
  assert.equal(c.confirm(words[0]).matched, 1);
  return c;
}

test("Russian window cut drops two short words only with three distinct literal anchors", () => {
  const text = "Он, Вот и слышит будто стон";
  const c = started("ru", text);
  const spoken = "слышит будто стон";
  assert.equal(c.confirm(spoken, false, true).advanced, 0);
  const result = c.confirm(spoken);
  assert.deepEqual(result.skipped, [1, 2]);
  assert.equal(result.matched, 3);
  assert.equal(started("ru", text).confirm("слышит будто").advanced, 0);
  assert.equal(started("ru", text + " " + spoken).confirm(spoken).advanced, 0);
  assert.equal(started("ru", "Он, Вчера я слышит будто стон").confirm(spoken).advanced, 0);
});

test("a unique last word survives one misheard Russian inflection, never a missing or truncated ending", () => {
  const text = "Хочу быть столбовою дворянкой";
  const spoken = "хочу быть столбовой дворянкой";
  const c = page(text);
  c.confirm("хочу быть", false, true);
  const r = c.confirm(spoken);
  assert.deepEqual(r.skipped, [2]);
  assert.equal(r.matched, 1);
  assert.equal(c.isPageComplete, true);
  assert.equal(page(text).confirm(spoken).matched, 2, "no earlier evidence");
  for (const last of ["столбовой двор", "дворянкой", "столбовой", "старухой дворянкой"]) {
    const other = page(text);
    other.confirm("хочу быть", false, true);
    assert.equal(other.confirm("хочу быть " + last).advanced, 0);
  }
});

test("English short tokens can extend the exact anchor, never replace it", () => {
  const reader = () => {
    const c = new VerifiedReadingCursor();
    c.setPage("Goldilocks woke up saw the three bears".split(" "), 0, "en");
    return c;
  };
  assert.equal(reader().confirm("goldilucks woke up saw").advanced, 0);
  assert.equal(reader().confirm("goldilucks woke up saw [unk] three bears").advanced, 0);
  const result = reader().confirm("goldilucks woke up saw the three bears");
  assert.deepEqual(result.skipped, [0]);
  assert.equal(result.matched, 6);
  const text = "What was I saying? You were talking about yourself";
  const c = started("en", text);
  const spoken = "you were talking about yourself";
  assert.equal(c.confirm(spoken, false, true).advanced, 0);
  const end = c.confirm(spoken);
  assert.deepEqual(end.skipped, [1, 2, 3]);
  assert.equal(end.matched, 5);
  assert.equal(started("en", text).confirm("you were talking about").advanced, 0);
  assert.equal(started("en", text + " " + spoken).confirm(spoken).advanced, 0);
});

test("Kazakh repeated particles, compound words and shifted boundaries demand longer exact runs", () => {
  for (const [line, speech, missing, matched] of [
    ["Көрсем екен үйренсем екен деген жан", "үйренсем екен деген жан", [1], 4],
    ["Тышқан жеп-жеңіл болғандықтан түйе ештеңе сезбепті", "жеп жеме болғандықтан түйе ештеңе сезбепті", [1], 4],
    ["Таңбасы бар деп сұрапты аспанда жұлдыз жымыңдап", "ді сұрапты аспанда жұлдыз жымыңдап", [1, 2], 4],
    ["Айтылады Қожанасыр байыппен сенің қазаның менің үйімде", "қожанасырбаев пен сенің қазаның менің үйімде", [1, 2], 4],
  ]) {
    const c = started("kk", line);
    assert.equal(c.ahead(speech), 1);
    assert.equal(c.confirm(speech, false, false).advanced, 0);
    const end = c.confirm(speech);
    assert.deepEqual(end.skipped, missing);
    assert.equal(end.matched, matched);
    assert.equal(started("kk", line).confirm(speech.split(" ").slice(0, -2).join(" ")).advanced, 0);
  }
});

test("a sparse Russian probe keeps the exact neighbours of two misheard endings without paying for either", () => {
  const line = "На сметане мешён в печку сажён на окошке стужён";
  const heard = "на сметане мешон в печку сажём на окошке стужен";
  const c = page(line + " Колобок прыгнул");
  assert.equal(c.confirm("на сметане", false, true).matched, 2);
  const result = c.confirm(heard);
  assert.deepEqual(result.skipped, [2,5]);
  assert.equal(result.matched, 5);
  assert.equal(c.cursor, 9);
  assert.equal(c.confirm("колобок прыгнул").matched, 2);
  for (const [other, text] of [
    [line, heard.replace("в печку", "печку")],
    [line, heard.replace("мешон", "бежит")],
    [line + " На окошке стужён", heard],
    [line + " На сметане", heard],
  ]) {
    const b = page(other);
    b.confirm("на сметане", false, true);
    assert.equal(b.confirm(text).matched, 0);
    assert.equal(b.cursor, 2);
  }
});

test("a split English name and changed verb can recover only an unambiguous literal continuation", () => {
  const text = "Nia loved to look up at the night sky";
  const read = (heard, line = text, final = true) => {
    const c = new VerifiedReadingCursor();
    c.setPage(line.split(" "), 0, "en");
    return c.confirm(heard, final, !final);
  };
  const heard = "ne a love to look up at the night sky";
  const result = read(heard);
  assert.deepEqual(result.skipped, [0, 1]);
  assert.equal(result.matched, 7);
  assert.equal(result.advanced, 9);
  assert.equal(read(heard, text, false).advanced, 0);
  assert.equal(read(heard, text + " to look up at the").advanced, 0);
  for (const spoken of [
    "ne a love to look up at", "[unk] a love to look up at the night sky",
    "they are both to look at the dark star", "we a love to look up at the night sky",
    "ne a lost to look up at the night sky", "ne a love to look at the night sky",
  ]) assert.equal(read(spoken).advanced, 0, spoken);
});

test("a confirmed Russian prefix can keep a unique final phrase without paying for missing words", () => {
  const prefix = "захотелось старику колобка вот он";
  const ending = "испеки мне старая колобок";
  const text = prefix + " и просит " + ending;
  for (const left of [prefix, prefix + " и"]) {
    const c = page(text);
    c.confirm(left, false, true);
    const r = c.confirm(left + " " + ending);
    assert.equal(r.matched, 4);
    assert.deepEqual(r.skipped, left === prefix ? [5, 6] : [6]);
    assert.equal(c.isPageComplete, true);
  }
  const c = page(text);
  c.confirm(prefix + " и просит", false, true);
  const changed = c.confirm(text.replace("старая", "старый"));
  assert.deepEqual(changed.skipped, [9]);
  assert.equal(changed.matched, 3);
  assert.equal(c.isPageComplete, true);
  const partial = page(text);
  partial.confirm(prefix + " и", false, true);
  assert.equal(partial.confirm(prefix + " и испеки мне старая").advanced, 0);
  const ambiguous = page(text + " " + ending);
  ambiguous.confirm(prefix + " и", false, true);
  assert.equal(ambiguous.confirm(prefix + " и " + ending).advanced, 0);
});

for (const [lang, phrase] of [
  ["ru", "Привет! Я Bookser твой помощник"],
  ["kk", "Сәлем! Мен Bookser сенің көмекшіңмін"],
  ["en", "Hello! I'm Bookser your helper"],
]) {
  test(`Bookser in a ${lang} passage accepts an exact transcript without stalling or skipping`, () => {
    const page = phrase.split(" ");
    const c = new VerifiedReadingCursor();
    for (const name of lang === "en" ? ["bookser"] : ["bookser", "Буксер"]) {
      c.setPage(page, 0, lang);
      const result = c.confirm(phrase.replace("Bookser", name));
      assert.equal(result.matched, page.length);
      assert.deepEqual(result.skipped, []);
      assert.ok(c.isPageComplete);
    }
    for (const other of ["", "boxer", "bookstore", "[unk]", ...(lang === "en" ? ["буксер"] : [])]) {
      c.setPage(page, 2, lang);
      assert.equal(c.confirm(other).matched, 0);
      assert.equal(c.cursor, 2);
    }
  });
}
