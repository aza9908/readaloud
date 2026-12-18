import assert from "node:assert/strict";
import test from "node:test";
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
