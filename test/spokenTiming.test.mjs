import { test } from "node:test";
import assert from "node:assert/strict";
import { dialoguePadMs, AUTO_TURN_AFTER_LINE_MS, HINT_TIMEOUT_MS, LINE_TIMEOUT_MS, PATIENT_TIMEOUT_MS, spokenMs, synthesisMs, synthesisTimeoutMs, TAIL_PAD_MS } from "../src/lib/spokenTiming.ts";
import { idleLine, spokenTitle } from "../src/lib/shyraqLines.ts";

test("a short hint keeps the 5 s leash; a longer line gets time in proportion, never past 12 s", () => {
  const hint = { language: "ru", text: "Попробуй ещё раз." };
  assert.equal(synthesisTimeoutMs(hint), HINT_TIMEOUT_MS);
  const wallet = { language: "kk", text: "Бұл тиындар. Оларды кейіпкерлер дүкеніне немесе анаңның және әкеңнің сыйлықтарына жұмсауға болады." };
  assert.ok(synthesisTimeoutMs(wallet) > HINT_TIMEOUT_MS, "the old flat 5 s skipped long lines");
  assert.ok(synthesisTimeoutMs(wallet) >= synthesisMs(wallet.text, "kk") * 1.25);
  assert.equal(synthesisTimeoutMs({ language: "en", text: "word ".repeat(200) }), LINE_TIMEOUT_MS);
  assert.equal(synthesisTimeoutMs({ ...hint, patient: true }), PATIENT_TIMEOUT_MS);
  assert.ok(synthesisTimeoutMs(hint, true) >= 15000, "a part made while the previous one plays is not given up early");
});

test("spoken time grows with the text, is slower for a taught word and includes the tail pad", () => {
  assert.equal(spokenMs("", "ru"), 0);
  assert.ok(spokenMs("Привет!", "ru") > TAIL_PAD_MS);
  assert.ok(spokenMs("корзинка", "ru", true) > spokenMs("корзинка", "ru"));
  assert.ok(AUTO_TURN_AFTER_LINE_MS > 0 && AUTO_TURN_AFTER_LINE_MS < 2400);
});

test("a long book title is left out of a spoken line, never cut in the middle of a word", () => {
  const long = "Приключения маленького огонька в большом зимнем лесу у реки";
  assert.equal(spokenTitle("Репка"), "Репка");
  assert.equal(spokenTitle(long), "");
  for (const language of ["ru", "kk", "en"]) {
    const resume = idleLine({ screen: "library", mission: false, streak: 0, resumeTitle: long }, language);
    assert.doesNotMatch(resume, /Приключения/u);
    assert.ok(resume.length < 60, resume);
    assert.match(idleLine({ screen: "library", mission: false, streak: 0, resumeTitle: "Репка" }, language), /Репка/u);
  }
});

test("only between conversational phrases, a lively acknowledgement has a shorter pause", () => {
  const quick = dialoguePadMs("Ого!", "excited");
  assert.ok(quick > 0 && quick < dialoguePadMs("Я рядом.", "gentle"));
  assert.equal(dialoguePadMs("Ал сен ше?", "curious"), TAIL_PAD_MS);
  assert.equal(dialoguePadMs("Не торопись.", "calm"), TAIL_PAD_MS);
  assert.equal(dialoguePadMs("Думаю…", "gentle"), TAIL_PAD_MS);
});
