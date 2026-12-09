import { test } from "node:test";
import assert from "node:assert/strict";
import { VoiceQueue } from "../src/lib/voiceQueue.ts";

/**
 * Owner review 2026-12-10: "иногда Шырак не договаривает свои слова". Every new line used to stop
 * the current one, so an automatic line (praise, an idle hint, the next warm-up word) cut Shyraq off
 * mid-sentence. The voice queue: an automatic line waits; a tap interrupts; stop() drops the waiting.
 */
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test("an automatic line never cuts the current one: it starts after it finishes", async () => {
  const queue = new VoiceQueue();
  const said = [];
  const first = await queue.claim(false);
  said.push("praise:start");
  const waiting = queue.claim(true).then(turn => { said.push("hint:start"); return turn; });
  await tick();
  assert.deepEqual(said, ["praise:start"], "the hint waits");
  assert.equal(first.live, true, "the praise is still being said");
  said.push("praise:end");
  queue.release(first);
  const hint = await waiting;
  assert.deepEqual(said, ["praise:start", "praise:end", "hint:start"]);
  assert.equal(hint.live, true);
  queue.release(hint);
  assert.equal(queue.busy, false);
});

test("a line the child taps for interrupts at once, and the waiting automatic lines are dropped", async () => {
  const queue = new VoiceQueue();
  const current = await queue.claim(true);
  const queued = queue.claim(true);
  const tapped = await queue.claim(false);
  assert.equal(current.live, false, "the tap took the voice");
  assert.equal(await queued, null, "the automatic line that waited is not said after the tap");
  assert.equal(tapped.live, true);
  queue.release(current); // the interrupted line ending late must not free the tapped line's turn
  assert.equal(tapped.live, true);
  assert.equal(queue.busy, true);
});

test("stop() ends the line and cancels everything that waited (page turn, leaving the screen)", async () => {
  const queue = new VoiceQueue();
  const current = await queue.claim(false);
  const a = queue.claim(true);
  const b = queue.claim(true);
  assert.equal(queue.interrupt(), true);
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.equal(current.live, false);
  assert.equal(queue.busy, false);
  assert.equal(queue.interrupt(), false, "nothing to stop");
});

test("several automatic lines are said one after another, in order, never on top of each other", async () => {
  const queue = new VoiceQueue();
  const order = [];
  const speak = async name => {
    const turn = await queue.claim(true);
    if (!turn) return;
    order.push(name + ":start");
    await tick();
    order.push(name + ":end");
    queue.release(turn);
  };
  await Promise.all([speak("a"), speak("b"), speak("c")]);
  assert.deepEqual(order, ["a:start", "a:end", "b:start", "b:end", "c:start", "c:end"]);
});

test("the hook uses the queue: a new automatic part never calls stop() on the current one", async () => {
  const { readFile } = await import("node:fs/promises");
  const hook = await readFile(new URL("../src/hooks/useGuideVoice.ts", import.meta.url), "utf8");
  const speak = hook.slice(hook.indexOf("const speak = useCallback"), hook.indexOf("useEffect(() => {", hook.indexOf("const speak = useCallback")));
  assert.match(speak, /if \(!options\.automatic\) stop\(\);/u, "only a line the child asked for stops the current one");
  assert.match(speak, /queue\.current\.claim\(!!options\.automatic\)/u);
  assert.match(speak, /every\(part => "effect" in part\)\) return audio \? playEffects/u, "sound effects play beside the voice");
  assert.match(hook, /withTail\(audio, await audio\.decodeAudioData/u, "synthesised lines end with quiet");
  const page = await readFile(new URL("../src/pages/ReadingPage.tsx", import.meta.url), "utf8");
  assert.match(page, /line: "praise" \}\], \{ automatic: true \}/u, "the praise after a page waits its turn");
  assert.match(page, /guidePlaying\) return;/u, "the auto page turn waits while Shyraq speaks");
});
