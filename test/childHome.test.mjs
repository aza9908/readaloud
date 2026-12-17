import { test } from "node:test";
import assert from "node:assert/strict";
import { BADGE_COPY, CHILD_NAV, COLLECTION, HEROES, HOME, LIBRARY_COPY, PROGRESS, RANKING, REWARD, WISHES, durationText, unitCount } from "../src/lib/childCopy.ts";
import { BADGES } from "../src/lib/badgeList.ts";
import { CARDS, CARD_SETS } from "../src/lib/cards.ts";
import {
  badgeProgress, dailyGoalMinutes, dayKey, liveStreak, readingStreak, nextBadge, readingPath, readingWeek, readToday, rewardMoment,
} from "../src/lib/childHome.ts";

const page = words => Array.from({ length: words }, (_, i) => (i % 2 ? "кот" : "дом")).join(" ") + ".";
const book = (id, words = 20, extra = {}) => ({ id, title: "Книга " + id, language: "ru", pages: [page(words)], totalWords: words, band: "6-7", ...extra });
const profile = { age: 7 };

test("the path runs from finished books through the current one to what comes next", () => {
  const books = [book("a"), book("b"), book("c", 30), book("d", 10), book("e", 40)];
  const sessions = [
    { bookId: "a", bookTitle: "A", completed: true, updatedAt: 1 },
    { bookId: "b", bookTitle: "B", completed: false, updatedAt: 5, positionPct: 42 },
  ];
  const path = readingPath({ books, sessions, profile });
  assert.deepEqual(path.map(n => [n.bookId, n.state]), [["a", "done"], ["b", "current"], ["d", "next"], ["c", "next"], ["e", "next"]]);
  assert.equal(path[1].percent, 42);
  assert.equal(path[1].reason, "open");
  assert.equal(path[2].reason, "suggested", "shortest unread book at the reader's band comes next");
});

test("a first run puts the mission book in front, and an empty history still gives a current node", () => {
  const books = [book("x", 50), book("y", 10)];
  assert.deepEqual(readingPath({ books, sessions: [], profile, missionBookId: "x" }).map(n => [n.bookId, n.state, n.reason]),
    [["x", "current", "mission"], ["y", "next", "suggested"]]);
  assert.equal(readingPath({ books, sessions: [], profile })[0].state, "current");
  assert.deepEqual(readingPath({ books: [], sessions: [], profile }), [], "an empty library gives an empty path, not a crash");
});

test("a book finished and reopened counts once, as done", () => {
  const books = [book("a"), book("b")];
  const sessions = [
    { bookId: "a", bookTitle: "A", completed: true, updatedAt: 1 },
    { bookId: "a", bookTitle: "A", completed: false, updatedAt: 9, positionPct: 10 },
  ];
  const path = readingPath({ books, sessions, profile });
  assert.equal(path.filter(n => n.bookId === "a").length, 1);
  assert.equal(path[0].state, "done");
});

test("today's goal, the week and the live streak", () => {
  const now = new Date(2026, 11, 9, 15);
  const today = dayKey(now);
  assert.equal(today, "2026-12-09");
  assert.deepEqual(readToday([{ days: { [today]: { ms: 4 * 60000 + 59000, words: 40 } } }, { days: { [today]: { ms: 60000, words: 9 } } }, {}], today),
    { minutes: 5, words: 49 });
  assert.equal(dailyGoalMinutes(6), 10);
  assert.equal(dailyGoalMinutes(9), 15);
  const week = readingWeek([{ days: { "2026-12-04": { words: 3 } } }], { streak: 2, lastReadDay: "2026-12-08" }, now);
  assert.equal(week.length, 7);
  assert.deepEqual(week.filter(d => d.read).map(d => d.key), ["2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.equal(week.at(-1).today, true);
  assert.equal(liveStreak({ streak: 2, lastReadDay: "2026-12-08" }, now), 2);
  assert.equal(liveStreak({ streak: 5, lastReadDay: "2026-12-06" }, now), 0, "a broken streak shows as zero");
  const days = (...keys) => [{ days: Object.fromEntries(keys.map(k => [k, { words: 5, ms: 1000 }])) }];
  assert.equal(readingStreak(days(today), {}, now), 1, "reading today counts before the book is finished");
  assert.equal(readingStreak(days("2026-12-07", "2026-12-08"), {}, now), 2, "yesterday keeps the streak alive");
  assert.equal(readingStreak(days(today), { streak: 4, lastReadDay: "2026-12-08" }, now), 5, "today adds to the kept streak");
  assert.equal(readingStreak(days(today), { streak: 4, lastReadDay: today }, now), 4, "a day is never counted twice");
  assert.equal(readingStreak(days("2026-12-07", "2026-12-08", today), { streak: 1, lastReadDay: today }, now), 3);
  assert.equal(readingStreak(days("2026-12-06"), { streak: 5, lastReadDay: "2026-12-06" }, now), 0);
});

test("badge progress counts toward the next badge and never past it", () => {
  const progress = badgeProgress({ totalWords: 120, totalMs: 4 * 60000, booksCompleted: 1 }, [{ durationMs: 200000 }],
    [{ id: "word_wizard", earnedAt: 1 }, { id: "century_reader", earnedAt: 2 }]);
  assert.equal(progress.length, 8);
  assert.deepEqual(progress.slice(0, 2).map(p => p.id), ["word_wizard", "century_reader"]);
  const worm = progress.find(p => p.id === "bookworm");
  assert.deepEqual([worm.value, worm.target, worm.earned], [120, 300, false]);
  assert.equal(progress.find(p => p.id === "reading_star").value, 3, "the longest session counts for the 3-minute badge");
  assert.equal(nextBadge(progress).id, "first_story", "a badge already reached but not yet awarded is the closest");
});

test("reward moments: a finished book, then a new badge, then coins; nothing the first time or after spending", () => {
  const seen = { coins: 10, books: 1, badges: ["a"] };
  assert.equal(rewardMoment(null, seen), null);
  assert.deepEqual(rewardMoment(seen, { coins: 60, books: 2, badges: ["a", "b"] }), { kind: "book", coins: 50, books: 1 });
  assert.deepEqual(rewardMoment(seen, { coins: 10, books: 1, badges: ["a", "b"] }), { kind: "badge", id: "b" });
  assert.deepEqual(rewardMoment(seen, { coins: 25, books: 1, badges: ["a"] }), { kind: "coins", coins: 15 });
  assert.equal(rewardMoment(seen, { coins: 2, books: 1, badges: ["a"] }), null);
});

test("all child screens, card sets and earned badges have copy for every selected language", () => {
  function check(ru, other, language, path) {
    if (typeof ru === "object") {
      assert.deepEqual(Object.keys(other).sort(), Object.keys(ru).sort(), path);
      for (const key of Object.keys(ru)) check(ru[key], other[key], language, path + "." + key);
      return;
    }
    const text = typeof other === "function" ? other(2, 4) : other;
    assert.ok(typeof text === "string" && text.trim(), path);
    if (language === "en") assert.doesNotMatch(text, /\p{Script=Cyrillic}/u, path);
    if (language === "kk" && typeof ru === "string" && ru !== "Рейтинг") assert.notEqual(text, ru, path);
  }
  const tables = { CHILD_NAV, COLLECTION, HEROES, HOME, LIBRARY_COPY, PROGRESS, RANKING, REWARD, WISHES, ...BADGE_COPY };
  for (const language of ["ru", "kk", "en"]) {
    for (const [name, copy] of Object.entries(tables)) check(copy.ru, copy[language], language, name);
    for (const { id } of BADGES) assert.ok(BADGE_COPY[id][language].title, id);
    for (const key of CARD_SETS) assert.ok(COLLECTION[language].names[key], key);
    for (const card of CARDS) assert.ok(card.name[language] && card.fact[language], card.id);
  }
});

test("completed reading sessions use the interface language for counts and time", () => {
  assert.equal(unitCount("ru", "words", 21), "21 слово");
  assert.equal(unitCount("kk", "words", 21), "21 сөз");
  assert.equal(unitCount("en", "words", 1), "1 word");
  assert.equal(unitCount("en", "words", 21), "21 words");
  assert.equal(durationText("en", 62500), "1 min 3 sec");
  assert.equal(durationText("kk", 62500), "1 мин 3 сек");
  assert.equal(durationText("ru", 10000), "10 сек");
});
