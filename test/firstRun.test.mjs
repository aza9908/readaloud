import { test } from "node:test";
import assert from "node:assert/strict";
import {
  beginMission, completeMission, earnedToday, firstRunKey, idleMaySpeak, localDay, markWalletShown, missionActive,
  missionCardIndex, missionReward, needsFirstRun, onboardingEnabled, ONBOARDING_SWITCH, pickFirstBook, readFirstRun,
  shouldShowWallet, takeOncePerSession, writeFirstRun, WARMUP_EXPLAINED,
} from "../src/lib/firstRun.ts";
import { awardForVerifiedWords, DAILY_SOFT_CAP, OVER_CAP_RATE } from "../src/lib/coins.ts";
import { coachLine, FIRST_RUN, idleLine, MISSION, WALLET, WARMUP_INTRO } from "../src/lib/shyraqLines.ts";

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)), data };
}

const fresh = { totalWords: 0, booksCompleted: 0 };

test("only a reader who has never read gets the intro, once", () => {
  assert.equal(needsFirstRun(fresh, null), true);
  assert.equal(needsFirstRun({ totalWords: 12, booksCompleted: 0 }, null), false, "readers from before the feature skip it");
  assert.equal(needsFirstRun({ totalWords: 0, booksCompleted: 1 }, null), false);
  assert.equal(needsFirstRun(fresh, beginMission("turnip")), false, "the intro never repeats once a mission started");
  assert.equal(needsFirstRun(fresh, { stage: "done" }), false);
  assert.equal(needsFirstRun(fresh, null, false), false, "test fixtures can switch it off");
});

test("the switch and the per-profile state survive storage and broken values", () => {
  const store = memory();
  assert.equal(onboardingEnabled(store), true);
  assert.equal(onboardingEnabled(memory({ [ONBOARDING_SWITCH]: "off" })), false);
  assert.equal(onboardingEnabled(null), true);
  assert.equal(readFirstRun(store, "kid"), null);
  writeFirstRun(store, "kid", beginMission("turnip"));
  assert.deepEqual(readFirstRun(store, "kid"), { stage: "mission", bookId: "turnip" });
  assert.equal(readFirstRun(store, "other"), null, "state is per profile");
  assert.equal(readFirstRun(memory({ [firstRunKey("kid")]: "{nope" }), "kid"), null);
  assert.equal(readFirstRun(memory({ [firstRunKey("kid")]: JSON.stringify({ stage: "later" }) }), "kid"), null);
  const throwing = { getItem() { throw new Error("private mode"); }, setItem() { throw new Error("private mode"); } };
  assert.equal(readFirstRun(throwing, "kid"), null);
  assert.equal(onboardingEnabled(throwing), true);
  assert.doesNotThrow(() => writeFirstRun(throwing, "kid", { stage: "done" }));
});

test("mission moves from active to done and keeps the chosen book", () => {
  const started = beginMission("turnip");
  assert.equal(missionActive(started), true);
  assert.deepEqual(beginMission(null), { stage: "mission" });
  const done = completeMission(started);
  assert.deepEqual(done, { stage: "done", bookId: "turnip" });
  assert.equal(missionActive(done), false);
  assert.equal(missionActive(null), false);
});

const book = (id, language, pages, extra = {}) => ({ id, language, pages, ...extra });
const short = "Кот спит. Мама дома.";
const long = "Жил-был в степи маленький огонёк по имени Шырақ. Каждое утро он просыпался раньше всех и освещал дорогу путникам, а потом долго смотрел, как над рекой поднимается туман и птицы начинают свои утренние песни.";

test("the first book matches the reader's language and age, then the shortest first page", () => {
  const books = [
    book("hard", "ru", [long, long], { band: "12-14" }),
    book("kk", "kk", [short], { band: "6-7" }),
    book("ref", "ru", [short], { band: "6-7", readingCategory: "reference" }),
    book("age-long", "ru", [long], { band: "6-7" }),
    book("age-short", "ru", [short, long], { band: "6-7" }),
  ];
  assert.equal(pickFirstBook(books, 7, "ru")?.id, "age-short");
  assert.equal(pickFirstBook(books, 7, "kk")?.id, "kk");
  assert.equal(pickFirstBook(books, 7, "en"), null);
  assert.equal(pickFirstBook([], 7, "ru"), null);
  // No book at the reader's band: one band easier wins over one band harder.
  const around = [book("harder", "ru", [short], { band: "10-11" }), book("easier", "ru", [long], { band: "6-7" })];
  assert.equal(pickFirstBook(around, 9, "ru")?.id, "easier");
  assert.equal(pickFirstBook([book("only", "ru", [short], { band: "12-14" })], 5, "ru")?.id, "only");
  // An old profile of 4 or 5 years starts at 6-7 (bands of 2026-12-11).
  assert.equal(pickFirstBook([book("young", "ru", [long], { band: "6-7" }), book("mid", "ru", [short], { band: "8-9" })], 4, "ru")?.id, "young");
  assert.equal(pickFirstBook([book("empty", "ru", ["  "], { band: "6-7" })], 7, "ru"), null);
});

test("the mission promises exactly what awardPage pays for the page (coins.ts)", () => {
  assert.equal(missionReward(14), awardForVerifiedWords([...Array(14).keys()], [], 0).coins);
  assert.equal(missionReward(14), 14);
  assert.equal(missionReward(0), 0);
  // Near the daily soft cap the promise shrinks the same way the award does.
  const near = DAILY_SOFT_CAP - 4;
  assert.equal(missionReward(14, near), Math.floor(4 + 10 * OVER_CAP_RATE));
  assert.equal(earnedToday({ coinsToday: 30, coinsTodayDay: "2026-12-05" }, "2026-12-05"), 30);
  assert.equal(earnedToday({ coinsToday: 30, coinsTodayDay: "2026-12-04" }, "2026-12-05"), 0);
  assert.equal(earnedToday({}, "2026-12-05"), 0);
  assert.equal(localDay(new Date(2026, 0, 7)), "2026-01-07");
});

test("the wallet bubble shows once, only for onboarded readers", () => {
  assert.equal(shouldShowWallet(beginMission("a"), 0, true), true);
  assert.equal(shouldShowWallet(beginMission("a"), 40, true), true, "the mission's page always explains the wallet");
  assert.equal(shouldShowWallet({ stage: "done" }, 0, false), true, "skipped the mission: the first coins explain it");
  assert.equal(shouldShowWallet({ stage: "done" }, 25, false), false);
  assert.equal(shouldShowWallet(null, 0, false), false, "readers from before the feature never see it");
  const seen = markWalletShown(completeMission(beginMission("a")));
  assert.deepEqual(seen, { stage: "done", bookId: "a", wallet: true });
  assert.equal(shouldShowWallet(seen, 0, true), false);
  assert.deepEqual(markWalletShown(null), { stage: "done", wallet: true });
});

test("the mission card is the mission's book when it is on the shelf, else the first card", () => {
  assert.equal(missionCardIndex(["a", "b", "c"], beginMission("b")), 1);
  assert.equal(missionCardIndex(["a", "b"], beginMission("gone")), 0);
  assert.equal(missionCardIndex(["a", "b"], beginMission()), 0);
  assert.equal(missionCardIndex([], beginMission("a")), -1);
  assert.equal(missionCardIndex(["a"], { stage: "done" }), -1);
  assert.equal(missionCardIndex(["a"], null), -1);
});

test("idle Shyraq speaks only into silence and only once", () => {
  const calm = { spokenThisVisit: false, playing: false, dialogOpen: false, hidden: false };
  assert.equal(idleMaySpeak(calm), true);
  assert.equal(idleMaySpeak({ ...calm, spokenThisVisit: true }), false);
  assert.equal(idleMaySpeak({ ...calm, playing: true }), false);
  assert.equal(idleMaySpeak({ ...calm, dialogOpen: true }), false);
  assert.equal(idleMaySpeak({ ...calm, hidden: true }), false);
});

test("idle lines fit the screen in all three languages", () => {
  for (const language of ["ru", "kk", "en"]) {
    const mission = idleLine({ screen: "library", mission: true, streak: 5, resumeTitle: "Репка" }, language);
    const resume = idleLine({ screen: "library", mission: false, streak: 5, resumeTitle: "Репка", suggestTitle: "Теремок" }, language);
    const streak = idleLine({ screen: "library", mission: false, streak: 3, suggestTitle: "Теремок" }, language);
    const suggest = idleLine({ screen: "library", mission: false, streak: 1, suggestTitle: "Теремок" }, language);
    const empty = idleLine({ screen: "library", mission: false, streak: 0 }, language);
    const profiles = idleLine({ screen: "profiles", readers: 2 }, language);
    const none = idleLine({ screen: "profiles", readers: 0 }, language);
    assert.ok(resume.includes("Репка"));
    assert.ok(!mission.includes("Репка"), "the mission comes first");
    assert.ok(streak.includes("3"));
    assert.ok(suggest.includes("Теремок"));
    assert.equal(new Set([mission, resume, streak, suggest, empty, profiles, none]).size, 7);
    for (const line of [mission, resume, streak, suggest, empty, profiles, none]) assert.ok(line.length <= 120, line);
  }
  assert.equal(idleLine({ screen: "library", mission: false, streak: 2 }, "ru"), "Уже 2 дня подряд с книгой! Почитаем и сегодня?");
  assert.equal(idleLine({ screen: "library", mission: false, streak: 5 }, "ru"), "Уже 5 дней подряд с книгой! Почитаем и сегодня?");
});

test("spoken lines stay short enough to be cached, and the copy agrees with coins", () => {
  for (const language of ["ru", "kk", "en"]) {
    for (const line of [FIRST_RUN[language].hello, FIRST_RUN[language].tiyn, WALLET[language].line, WARMUP_INTRO[language]]) {
      assert.ok(line.length <= 160, `${language}: ${line.length} chars`);
    }
    assert.ok(MISSION[language].chip(14).includes("14"));
  }
  assert.equal(MISSION.ru.chip(21), "Миссия 1: прочитай первую страницу и получи 21 тиын");
  assert.equal(MISSION.ru.chip(23), "Миссия 1: прочитай первую страницу и получи 23 тиына");
  assert.equal(MISSION.ru.done(14), "Миссия 1 выполнена! +14 тиынов");
  assert.match(WARMUP_INTRO.ru, /три трудных слова/);
});

test("Kazakh coaching conveys intent without adding any spoken tags to the caption", () => {
  for (const [cue, phrase, mood] of [
    ["welcome", FIRST_RUN.kk.hello, "cheerful"],
    ["reward", WALLET.kk.line, "proud"],
    ["prompt", "Бірге оқимыз ба?", "curious"],
    ["retry", "Сәл қалды! Қайталап көр.", "gentle"],
  ]) {
    assert.deepEqual(coachLine("kk", phrase, cue), { language: "kk", text: phrase, mood });
    for (const language of ["ru", "en"]) {
      const text = FIRST_RUN[language].hello;
      assert.deepEqual(coachLine(language, text, cue), { language, text });
    }
  }
});

test("English reward lines use coin and coins in speech, captions and the mission", () => {
  for (const line of [FIRST_RUN.en.tiyn, WALLET.en.line]) {
    assert.match(line, /\bcoins\b/iu);
    assert.doesNotMatch(line, /tiyn|тиын/iu);
  }
  for (const line of [MISSION.en.chip, MISSION.en.done]) {
    assert.match(line(1), /\b1 coin$/u);
    for (const n of [0, 2, 21]) assert.ok(line(n).endsWith(`${n} coins`));
  }
  assert.match(FIRST_RUN.kk.tiyn, /тиын/u);
  assert.match(WALLET.kk.line, /тиын/u);
});

test("the warm-up explanation is spoken once per session", () => {
  const session = memory();
  assert.equal(takeOncePerSession(session, WARMUP_EXPLAINED), true);
  assert.equal(takeOncePerSession(session, WARMUP_EXPLAINED), false);
  assert.equal(takeOncePerSession(null, WARMUP_EXPLAINED), false);
});
