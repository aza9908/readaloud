// The ASR scorecard's gate and summary (speech/evaluation/scorecard-lib.mjs). Pure logic, no model.
const test = require("node:test");
const assert = require("node:assert/strict");

const lib = () => import("../evaluation/scorecard-lib.mjs");

function card(overrides = {}, shared = { "load.p95": 2.3 }) {
  const metrics = {
    "accept.alone": 70, "accept.afterWord": 80, "accept.readingWord": 72, "accept.readingFluent": 90,
    "fa.all": 6.7, "fa.near": 9, "fa.nearAfterWord": 7, "fa.random": 1, "fa.trunc": 8, "fa.noise": 0,
    "fa.skip": 4, "fa.substitute": 8, "fa.silence": 0, "pages.word": 67, "pages.fluent": 79, "pages.afterSkip": 50,
    "stalls.word": 0.5, "stalls.fluent": 0.3, "wer.fleurs": 9, "latency.p95": 400, "latency.p50": 300,
    "slice.child": 68, "slice.snr10": 60, ...overrides,
  };
  const counts = { "accept.alone": 700, "fa.all": 800, "fa.near": 300, "fa.nearAfterWord": 60, "fa.noise": 40, "fa.skip": 24, "fa.substitute": 24,
    "fa.silence": 24, "pages.word": 24, "pages.fluent": 24, "pages.afterSkip": 24, "accept.readingWord": 200, "accept.readingFluent": 200, "slice.child": 450, "slice.snr10": 700 };
  const box = { metrics, counts };
  return { schema: 1, date: "2026-12-10", label: "test", languages: { ru: structuredClone(box), kk: structuredClone(box), en: structuredClone(box) }, shared: { metrics: shared, counts: {} } };
}

test("the same scorecard does not pass: nothing got better", async () => {
  const { gate } = await lib();
  const result = gate(card(), card());
  assert.equal(result.failed.length, 0);
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.gain, false);
});

test("an acceptance gain with false acceptance held passes", async () => {
  const { gate } = await lib();
  const result = gate(card({ "accept.alone": 72, "fa.all": 7.5 }), card());
  assert.equal(result.verdict, "PASS", JSON.stringify(result.failed));
});

test("false acceptance up by more than one point fails, whatever the gain", async () => {
  const { gate } = await lib();
  const result = gate(card({ "accept.alone": 81, "fa.all": 10 }), card());
  assert.equal(result.verdict, "FAIL");
  assert.ok(result.failed.some(c => c.key === "fa.all"));
});

test("a concentrated rise in one false-acceptance type fails even when the total holds", async () => {
  const { gate } = await lib();
  const result = gate(card({ "accept.alone": 72, "fa.nearAfterWord": 12 }), card());
  assert.equal(result.verdict, "FAIL");
  assert.deepEqual([...new Set(result.failed.map(c => c.key))], ["fa.nearAfterWord"]);
  // Small samples: two more cases are tolerated (2 of 24 pages = 8.3 points).
  assert.equal(gate(card({ "accept.alone": 72, "fa.skip": 12 }), card()).verdict, "PASS");
});

test("latency above +20 % fails; 20 % faster with equal accuracy passes", async () => {
  const { gate } = await lib();
  assert.equal(gate(card({ "accept.alone": 75, "latency.p95": 490 }), card()).verdict, "FAIL");
  assert.equal(gate(card({ "latency.p95": 320 }), card()).verdict, "PASS");
  assert.equal(gate(card({ "accept.alone": 75 }, { "load.p95": 3 }), card()).verdict, "FAIL");
});

test("a lost page, a child-voice drop or a worse base model fails", async () => {
  const { gate } = await lib();
  assert.equal(gate(card({ "accept.alone": 75, "pages.word": 58 }), card()).verdict, "FAIL");
  assert.equal(gate(card({ "accept.alone": 75, "slice.child": 60 }), card()).verdict, "FAIL");
  assert.equal(gate(card({ "accept.alone": 75, "wer.fleurs": 10.5 }), card()).verdict, "FAIL");
});

test("a metric missing on one side is skipped, not failed", async () => {
  const { gate } = await lib();
  const candidate = card({ "accept.alone": 72 });
  delete candidate.languages.kk.metrics["wer.fleurs"];
  const result = gate(candidate, card());
  assert.equal(result.verdict, "PASS");
  assert.ok(result.skipped.includes("kk wer.fleurs"));
});

test("the summary line carries values and deltas", async () => {
  const { summaryLine } = await lib();
  const line = summaryLine(card({ "fa.all": 7.2, "latency.p95": 440 }), card(), "kk");
  assert.match(line, /^kk accept 70\.0% \(\+0\.0\) \| ctx 80\.0% \(\+0\.0\) \| FA 7\.2% \(\+0\.5\) \|/);
  assert.match(line, /p95 440 ms \(\+10%\)/);
});

test("server switches are the only overrides accepted", async () => {
  const { parseEnv } = await import("../evaluation/scorecard.mjs");
  assert.deepEqual(parseEnv("BOOKSER_HOTWORD_SCORE=4.5 BOOKSER_FIRST_WORD_CONTEXT=session,voice"),
    { BOOKSER_HOTWORD_SCORE: "4.5", BOOKSER_FIRST_WORD_CONTEXT: "session,voice" });
  assert.deepEqual(parseEnv(""), {});
  assert.deepEqual(parseEnv("BOOKSER_GOP_VETO=ru=5,kk=7"), { BOOKSER_GOP_VETO: "ru=5,kk=7" });
  assert.throws(() => parseEnv("PATH=/tmp"));
  assert.throws(() => parseEnv("NODE_OPTIONS=--require=x"));
  // The reading engine's timing, so a client change gets a same-run control.
  assert.deepEqual(parseEnv('SIM_TUNE={"minProbe":0.35,"paceShare":0.6} BOOKSER_X=1'), { SIM_TUNE: '{"minProbe":0.35,"paceShare":0.6}', BOOKSER_X: "1" });
  assert.throws(() => parseEnv('SIM_TUNE={"minProbe":"x"}'));
  assert.throws(() => parseEnv("SIM_TUNE=[1]"));
  assert.throws(() => parseEnv('SIM_TUNE={"__proto__":1}'));
});
