import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createGaze, pupilOffset } from "../src/shyrak/bookserGaze.ts";
import { SHYRAK_ASSETS, videoSources } from "../src/shyrak/assets.ts";

const { forest, intro, introWindow } = SHYRAK_ASSETS;
const supported = (...codecs) => ({
  canPlayType: type => codecs.some(codec => type === `video/mp4; codecs="${codec}"`) ? "probably" : "",
});
const all = supported("hvc1.2.4.L150.90", "avc1.640032", "avc1.640028", "avc1.64001F");

test("iOS tries the full forest and retains the bundled H.264 fallback, never the web-only 720p file", () => {
  for (const scene of [forest, ...intro]) {
    assert.deepEqual(videoSources(scene, "ios", all), [...scene.uhd, ...scene.hq]);
    assert.deepEqual(videoSources(scene, "ios", supported()), scene.hq);
  }
});

test("high-density screens prefer HEVC, with distinct H.264 levels for forest, intro and small screens", () => {
  assert.deepEqual(videoSources(forest, "uhd", all), [...forest.uhd, ...forest.hq, ...forest.lite]);
  assert.deepEqual(videoSources(forest, "uhd", supported("avc1.640032", "avc1.64001F")), [...forest.hq, ...forest.lite]);
  const limited = supported("avc1.640028", "avc1.64001F");
  assert.deepEqual(videoSources(forest, "hq", limited), forest.lite);
  assert.deepEqual(videoSources(intro[0], "hq", limited), [...intro[0].hq, ...intro[0].lite]);
});

test("metered playback stays small, and a missing decoder or a still image produces no video request", () => {
  assert.deepEqual(videoSources(forest, "lite", all), [...forest.lite, ...forest.hq]);
  assert.deepEqual(videoSources(forest, "uhd", supported()), []);
  assert.deepEqual(videoSources(introWindow, "ios", all), []);
});

test("eyes explore both sides and heights through complete loops without snapping", () => {
  for (const fps of [24, 30, 60]) {
    const gaze = createGaze();
    let x = 0, y = 0;
    const positions = new Set();
    for (let i = 0; i < fps * 65; i++) {
      const next = gaze.advance("idle", 1 / fps);
      assert.ok(Math.hypot(next.x - x, next.y - y) < 4.8 / fps);
      ({ x, y } = next);
      if (x > .8) positions.add("right");
      if (x < -.8) positions.add("left");
      if (y > .65) positions.add("down");
      if (y < -.5) positions.add("up");
    }
    assert.equal(positions.size, 4);
  }
});

test("touch focus is temporary, with safe pupil margins across mood changes", () => {
  const gaze = createGaze();
  gaze.target(33, -50);
  gaze.target(NaN, Infinity);
  let x = 0, y = 0;
  for (let i = 0; i < 1200; i++) {
    const mood = ["thinking", "speaking", "sleepy", "happy"][Math.floor(i / 300)];
    const next = gaze.advance(mood, 1 / 60);
    assert.ok(Math.hypot(next.x - x, next.y - y) < .25);
    ({ x, y } = next);
    if (i === 50) assert.ok(x > .95 && y < -.95);
    if (i === 130) assert.ok(x < .3);
    for (const right of [false, true]) {
      const p = pupilOffset(x, y, right);
      assert.ok(Math.hypot(p.x, p.y) < .551);
    }
  }
});

test("all forest clips have one 8.2 second turn, with matching poster revisions", () => {
  const clips = [...forest.uhd, ...forest.hq, ...forest.lite];
  const revision = forest.poster.split("?")[1];
  assert.ok(revision);
  assert.equal(forest.posterSet.split(revision).length, 3);
  for (const url of clips) {
    const [filename, version] = url.split("?");
    assert.equal(version, revision);
    const file = readFileSync(new URL("../public" + filename, import.meta.url));
    const mvhd = file.indexOf("mvhd"), stsz = file.indexOf("stsz");
    assert.ok(mvhd > 0 && stsz > 0);
    assert.equal(file[mvhd + 4], 0);
    assert.equal(file.readUInt32BE(mvhd + 20) / file.readUInt32BE(mvhd + 16), 8.2);
    assert.equal(file.readUInt32BE(stsz + 12), 246);
  }
});
