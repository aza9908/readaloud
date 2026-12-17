// Bookser's lip-sync (owner: «the mouth should move according to the words»). For recorded guide lines with
// letter timestamps (RU, KK, EN), the same pipeline as the app at 60 fps: viseme at t + 40 ms look-ahead
// (useGuideVoice), mouthPose, stepPose. Every м/б/п (m/b/p) must reach a closed mouth within ±50 ms of its
// middle; every open vowel (а/ә/я, a) an open one (vowels shorter than 40 ms are reduced and skipped). The viseme timeline is snapshotted.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { buildMouthTrack, mouthAt, visemeFor } from "../src/lib/guideArticulation.ts";
import { mouthPose, stepPose, REST_MOUTH } from "../src/shyrak/bookserMouth.ts";

const LINES = ["ru-intro", "ru-introHelp", "ru-idle", "kk-intro", "kk-introHelp", "kk-praise", "en-intro", "en-introHelp"];
const CLOSED = 0.45, OPEN = 0.75, STEP = 1 / 60, LOOKAHEAD = 0.04;

function simulate(timing) {
  const cues = buildMouthTrack(null, "", timing);
  const end = timing[timing.length - 1][2] + 0.3;
  const pose = { ...REST_MOUTH }, target = { ...REST_MOUTH }, frames = [];
  for (let t = 0; t < end; t += STEP) {
    const shape = mouthAt(cues, t + LOOKAHEAD);
    const silent = shape.opening === 0 && shape.seal === 0;
    if (silent) Object.assign(target, { height: 0.42, width: 0.96, round: 0 });
    else mouthPose(shape, 0.7, target);
    stepPose(pose, target, STEP, true);
    frames.push([t, pose.height]);
  }
  return frames;
}

const near = (frames, middle, test) => frames.some(([t, h]) => Math.abs(t - middle) <= 0.05 && test(h));

for (const name of LINES) test(`lip-sync: ${name}`, () => {
  const timing = JSON.parse(readFileSync(new URL(`../src/assets/guide/${name}.timing.json`, import.meta.url)));
  const frames = simulate(timing);
  let bilabials = 0, vowels = 0;
  for (const [letter, start, end] of timing) {
    const middle = (start + end) / 2, viseme = visemeFor(letter);
    if (viseme === "closed") {
      bilabials++;
      assert.ok(near(frames, middle, h => h <= CLOSED), `${name}: «${letter}» at ${middle.toFixed(2)} s did not close the lips`);
    }
    // a vowel under 40 ms is reduced in speech (English «a» as a word is a schwa): it need not open fully
    if (viseme === "open" && end - start >= 0.04) {
      vowels++;
      assert.ok(near(frames, middle, h => h >= OPEN), `${name}: «${letter}» at ${middle.toFixed(2)} s did not open the mouth`);
    }
  }
  assert.ok(bilabials + vowels > 3, `${name}: too few letters checked`);
});

test("lip-sync: viseme timelines match the snapshot", () => {
  const file = new URL("./fixtures/visemes.json", import.meta.url);
  const now = Object.fromEntries(LINES.map(name => {
    const timing = JSON.parse(readFileSync(new URL(`../src/assets/guide/${name}.timing.json`, import.meta.url)));
    return [name, timing.filter(([letter]) => visemeFor(letter)).map(([letter, start]) => `${start.toFixed(2)}:${letter}:${visemeFor(letter)}`).join(" ")];
  }));
  if (!existsSync(file) || process.env.UPDATE_SNAPSHOTS) writeFileSync(file, JSON.stringify(now, null, 1) + "\n");
  assert.deepEqual(now, JSON.parse(readFileSync(file)));
});
