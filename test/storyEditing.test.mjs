import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { generateStoryOffline, planNames, storyPlans, tellPlan } from "../src/lib/storyGen.ts";
import { editedStoryResult, isStorySearchResult, trimToBudget } from "../src/lib/bookSources.ts";
import { readingTextKey, resumeWord, withReadingEdition } from "../src/lib/readingEdition.ts";

const languages = ["ru", "kk", "en"];
const invalidDash = /[—–]|(?:^|\s)-(?=\s)/u;
const ending = /[.!?…][»”"']?$/u;

test("every edited plot and both starter seeds contain complete, punctuated scenes", () => {
  assert.equal(new Set(storyPlans.map(p => p.topic)).size, 14);
  for (const plan of storyPlans) for (const language of languages) {
    for (const name of planNames(plan, language)) {
      const [title, ...pages] = tellPlan(plan, language, name);
      assert.ok(editedStoryResult({ title, pages }), plan.id + "/" + language);
      assert.ok(pages.every(p => !p.includes("@")));
    }
  }
  for (const file of ["../src/lib/starterBooks.json", "../seed/books.sample.json"]) {
    const books = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
    for (const b of books) for (const p of b.text.split(/\n\s*\n/u)) {
      assert.doesNotMatch(p, invalidDash);
      assert.match(p, ending);
    }
  }
});

test("short readings keep the same events and ending, including a request for a specific subject", () => {
  for (const language of languages) {
    const plot = storyPlans.find(p => p.id === "badgerrocket");
    const variants = [5, 8, 11].map(age => generateStoryOffline({topics:"школа",prompt:"ракета"}, language, age, 89));
    assert.deepEqual(variants.map(b => b.pages.length), [4, 5, 6]);
    assert.ok(variants.every(b => b.topic === "space" && b.title === plot[language][0]));
    for (const story of variants) assert.equal(story.pages.join("\n\n"), variants[2].pages.join("\n\n"));
    assert.ok(!generateStoryOffline({topics:"school",prompt:"дшоо"}, language, 6, 2).pages.join(" ").includes("дшоо"));
  }
  assert.ok(!editedStoryResult({title:"A tale",pages:["A beginning.","and then"]}));
  assert.ok(!editedStoryResult({title:"A tale",pages:["One morning.","Вот — ответ."]}));
});

test("revisions require the exact original words and paginate without moving the reader to a different scene", () => {
  const raw = {title:"An old title", pages:["An old oak bent down.", "The red kite landed on soft moss."]};
  const edition = {source:readingTextKey(raw.pages), title:"The kite", pages:["A tall oak bent down.", "The little red kite landed on soft moss."]};
  const book = withReadingEdition({...raw, readingEdition:edition});
  assert.equal(book.title, edition.title);
  assert.equal(book.totalWords, 13);
  assert.equal(resumeWord(book,{currentPage:1,currentWordIndex:2}), 3);
  assert.equal(resumeWord(book,{currentPage:1,currentWordIndex:7}), 8);
  assert.equal(resumeWord(book,{currentPage:1,currentWordIndex:2, readingRevision:book.readingRevision}), 2);
  assert.equal(resumeWord(book,{currentPage:1,currentWordIndex:3,readingRevision:"previous",nextWord:"landed,"}),4);
  assert.equal(resumeWord(book,{currentPage:1,currentWordIndex:7,readingRevision:"previous",nextWord:""}),8);
  assert.deepEqual(raw.pages,book.sourcePages);
  const mismatch = {...raw,pages:["Another tale.",raw.pages[1]],readingEdition:edition};
  assert.equal(withReadingEdition(mismatch), mismatch);
  const bad = {...raw, readingEdition:{...edition,pages:["A single page."]}};
  assert.equal(withReadingEdition(bad),bad);
});

test("online searches exclude indexes and the offline preview retains whole sentences", () => {
  assert.equal(isStorySearchResult("Путешествие в лес", "Однажды весной"),true);
  assert.equal(isStorySearchResult("Сборник/Оглавление", ""),false);
  assert.equal(isStorySearchResult("A Tale", "A Tale may refer to the following pages:"),false);
  assert.equal(trimToBudget("Он нашёл дом. Там горел свет. Кот спал.",4),"Он нашёл дом.");
  assert.equal(trimToBudget("This first sentence takes more words than the budget. A second sentence.",2),
    "This first sentence takes more words than the budget.");
});
