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

// Media clocks are in milliseconds. Assert that what we ship still matches all
// six captions, even if one language's copy changes independently of the film.
import { SHYRAK_COPY } from "../src/shyrak/copy.ts";
import { boundaries, durationMs, captionAt } from "../src/shyrak/introTimeline.ts";
import { prepareIntro } from "../scripts/shyrak-media/prepare-intro.mjs";
import { fileURLToPath } from "node:url";
const timeline = JSON.parse(readFileSync(new URL("../src/shyrak/introTiming.json", import.meta.url)));
const asset = url => readFileSync(new URL("../public"+url.split("?")[0], import.meta.url));
function movieClock(file) {
  const i = file.indexOf("mvhd");
  assert.ok(i > 0 && file[i + 4] === 0);
  assert.ok(file.indexOf("moov") < file.indexOf("mdat"),"playable before full download");
  return Math.round(1000 * file.readUInt32BE(i + 20) / file.readUInt32BE(i + 16));
}
for (const lang of ["ru","kk","en"]) {
  test("every word in the six intro scenes follows a full ElevenLabs track in "+lang, () => {
    const audio = asset(SHYRAK_ASSETS.narration(lang));
    assert.ok(audio.includes("mp4a") && Math.abs(movieClock(audio)-durationMs)<50);
    assert.equal(boundaries.length, 7);
    assert.equal(SHYRAK_COPY[lang].intro.length,6);
    for (const [scene,text] of SHYRAK_COPY[lang].intro.entries()) {
      const starts = timeline.words[lang][scene];
      assert.equal(starts.length,text.trim().split(/\s+/).length);
      assert.equal(captionAt(lang,boundaries[scene]).scene,scene);
      for (const [i,t] of starts.entries()) {
        assert.ok(t>=boundaries[scene] && t<boundaries[scene+1] && (!i || starts[i-1]<t));
        assert.equal(captionAt(lang,t).local,i);
      }
      assert.equal(captionAt(lang,boundaries[scene+1]-1).local,starts.length-1);
    }
    assert.equal(captionAt(lang,durationMs+10).scene,5);
    assert.equal(captionAt(lang,0).local,-1);
  });
}

test("one continuous intro per video tier, with an offline iOS fallback", () => {
  prepareIntro(fileURLToPath(new URL("../", import.meta.url)));
  const movie = SHYRAK_ASSETS.story;
  assert.deepEqual(videoSources(movie,"ios",all),[...movie.uhd,...movie.hq]);
  assert.deepEqual(videoSources(movie,"ios",supported()),movie.hq);
  assert.deepEqual(videoSources(movie,"lite",all),[...movie.lite,...movie.hq]);
  for(const [url,width] of [[movie.uhd[0],3840],[movie.hq[0],1920],[movie.lite[0],1280]]) {
    const file = asset(url);
    const tkhd=file.indexOf("tkhd");
    assert.equal(file.readUInt16BE(tkhd+80), width);
    assert.equal(file.readUInt16BE(tkhd+84), width*9/16);
    assert.equal(movieClock(file),durationMs);
    assert.equal(file.readUInt32BE(file.indexOf("stsz")+12),durationMs*30/1000);
  }
});
