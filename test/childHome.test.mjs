import { test } from "node:test";
import assert from "node:assert/strict";
import {
  badgeProgress, dailyGoalMinutes, dayKey, liveStreak, nextBadge, readingPath, readingWeek, readToday, rewardMoment,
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
