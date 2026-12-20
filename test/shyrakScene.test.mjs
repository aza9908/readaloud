import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createGaze, pupilOffset } from "../src/shyrak/bookserGaze.ts";
import { SHYRAK_ASSETS, videoSources, storyProfile, resumePicture, saveSceneData } from "../src/shyrak/assets.ts";
import { rigPixels, RIG_H, RIG_W } from "../src/shyrak/bookserRig.ts";

const { forest, intro, introWindow } = SHYRAK_ASSETS;
const supported = (...codecs) => ({
  canPlayType: type => codecs.some(codec => type === `video/mp4; codecs="${codec}"`) ? "probably" : "",
});
const all = supported("hvc1.2.4.L150.90", "avc1.640032", "avc1.640028", "avc1.64001F");

test("both HEVC tiers and a generic WebKit probe retain a single bundled AVC fallback", () => {
  for (const codec of ["hvc1.2.4.H150.90", "hvc1.2.4.L150.90", "hvc1"]) {
    for (const scene of [forest, SHYRAK_ASSETS.story]) {
      assert.deepEqual(videoSources(scene, "ios", supported(codec)), [...scene.uhd, ...scene.hq]);
    }
  }
  assert.equal(storyProfile(350, 3, undefined, false, 800), "uhd");
  assert.equal(storyProfile(350, 3, { saveData: true }, false, 800), "lite");
});

test("data saving blocks heavier web retries and large posters even after a failed decoder", t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { connection: { saveData: true } } });
  t.after(() => old ? Object.defineProperty(globalThis, "navigator", old) : delete globalThis.navigator);
  assert.equal(saveSceneData(), true);
  for (const scene of [forest, SHYRAK_ASSETS.story]) {
    assert.deepEqual(videoSources(scene, "uhd", all), scene.lite);
    assert.deepEqual(videoSources(scene, "lite", supported("avc1.640028", "avc1.640032")), []);
    assert.deepEqual(videoSources(scene, "ios", all), [...scene.uhd, ...scene.hq]);
  }
});

test("a replacement stream picks up the current loop or narration position", () => {
  for (const time of [4.2, 22.5]) {
    const video = { duration: time + 1, currentTime: 0 };
    resumePicture(video, time);
    assert.equal(video.currentTime, time);
    for (const invalid of [NaN, Infinity, -1, video.duration, video.duration + 1]) {
      resumePicture(video, invalid);
      assert.equal(video.currentTime, time);
    }
  }
});

test("Retina avatars use one pixel grid for texture choice, body and eyes", () => {
  assert.equal(rigPixels(210, 2).variant, "small");
  assert.equal(rigPixels(210, 3).variant, "full");
  assert.equal(rigPixels(210, 3).canvasHeight, 630);
  for (const height of [32, 110.5, 211, 257, 600, 960]) {
    for (const dpr of [1, 1.5, 2, 3, 4]) {
      const pixels = rigPixels(height, dpr);
      assert.equal(pixels.faceWidth % 2, 0);
      assert.ok(pixels.faceWidth <= RIG_W && pixels.faceHeight <= RIG_H);
      assert.ok(pixels.ratio <= 3);
    }
  }
});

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
import { boundaries, durationMs, captionAt, introFocus, introLight, introLightBounds, introExitMs, scheduleIntroExit } from "../src/shyrak/introTimeline.ts";
import { prepareIntro } from "../scripts/shyrak-media/prepare-intro.mjs";
import { fileURLToPath } from "node:url";
test("portrait framing eases through the grandmother dissolve without jumping at caption changes", () => {
  assert.equal(introFocus(0), 64);
  assert.ok(introFocus(6700) > 64);
  assert.equal(introFocus(7200), 71);
  assert.ok(introFocus(7700) < 78);
  assert.equal(introFocus(7900), 78);
  assert.equal(introFocus(durationMs), 39);
  for (let ms = 0; ms < durationMs; ms += 16) {
    assert.ok(Math.abs(introFocus(ms) - introFocus(ms + 16)) < 0.6);
  }
});
const timeline = JSON.parse(readFileSync(new URL("../src/shyrak/introTiming.json", import.meta.url)));
test("the light stays on the flame after cover cropping, including the wider fallback poster", () => {
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < .001);
  for (const [width, height] of [[390, 460], [768, 635], [1280, 720], [844, 390]]) {
    for (const poster of [false, true]) {
      const [w, h, cx, cy] = poster ? [1920, 1046, .288, .489] : [1280, 720, .431, .398];
      const scale = Math.max(width / w, height / h);
      const { x, y, size } = introLightBounds(width, height, poster);
      close((x + (w * scale - width) * .39) / scale / w, cx);
      close((y + (h * scale - height) * .5) / scale / h, cy);
      assert.ok(x > 0 && x < width && y > 0 && y < height);
      assert.ok(size > 0 && size < 1.1 * h * scale);
    }
  }
});
test("the final glow follows each voice, holds through the last word and rewinds without a timer", () => {
  assert.ok(introExitMs >= 400 && introExitMs <= 600);
  for (const lang of ["ru", "kk", "en"]) {
    const times = timeline.words[lang][5];
    const read = times[lang === "kk" ? 4 : 5];
    const [lead, final] = times.slice(-2);
    const light = ms => introLight(lang, ms);
    assert.equal(light(boundaries[5] + 600), 0);
    assert.ok(light(read) > 0 && light(read) < light(read - 450));
    assert.ok(light(lead) < light(final) && light(final) > .8);
    assert.equal(light(durationMs), 1);
    assert.equal(light(0), 0);
    for (let t = boundaries[5]; t <= durationMs; t += 16) {
      assert.ok(light(t) >= 0 && light(t) <= 1);
      assert.ok(Math.abs(light(t + 16) - light(t)) < .05);
    }
  }
});
test("backgrounding, restart and unmount cannot complete a cancelled intro or double its exit time", t => {
  const doc = new EventTarget(), pending = new Map();
  let now = 0, next = 0, visits = 0;
  const win = {
    setTimeout(fn, wait) { pending.set(++next, { fn, wait }); return next; },
    clearTimeout(id) { pending.delete(id); },
  };
  for (const [key, value] of Object.entries({ window: win, document: doc, performance: { now: () => now } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  function background(hidden) {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event("visibilitychange"));
  }
  const stop = scheduleIntroExit(() => visits++);
  assert.equal(pending.get(next).wait, introExitMs);
  now += 120;
  background(true);
  assert.equal(pending.size, 0);
  background(false);
  assert.equal(pending.get(next).wait, introExitMs - 120);
  stop();
  background(true);
  background(false);
  assert.equal(pending.size, 0);
  scheduleIntroExit(() => visits++);
  background(true);
  now += 5000;
  assert.equal(pending.size, 0);
  assert.equal(visits, 0);
  background(false);
  assert.equal(pending.get(next).wait, 0);
  pending.get(next).fn();
  background(true);
  background(false);
  assert.equal(pending.size, 0);
  assert.equal(visits, 1);
});
const asset = url => readFileSync(new URL("../public"+url.split("?")[0], import.meta.url));
function movieClock(file) {
  const i = file.indexOf("mvhd");
  assert.ok(i > 0 && file[i + 4] === 0);
  assert.ok(file.indexOf("moov") < file.indexOf("mdat"),"playable before full download");
  return Math.round(1000 * file.readUInt32BE(i + 20) / file.readUInt32BE(i + 16));
}
for (const lang of ["ru","kk","en"]) {
  test("every word in the six intro scenes follows the complete narration and music track in "+lang, () => {
    const url = SHYRAK_ASSETS.narration(lang);
    assert.match(url, lang === "ru" ? /\.m4a\?v=voice-ru-9cad0768$/ : /\.m4a\?v=voice15a$/);
    assert.notEqual(url.split("?")[1], SHYRAK_ASSETS.story.hq[0].split("?")[1]);
    const audio = asset(url);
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

import { markIntroSeen, startWithIntro } from "../src/shyrak/state.ts";

test("the narrated movie opens once at launch, including after the old silent intro", t => {
  const local = new Map([["bookser.shyrak.intro", "seen"], ["bookser.guide.intro", "seen"]]);
  const session = new Map();
  for (const [name, store] of [["localStorage", local], ["sessionStorage", session]]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: {
      getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
    }});
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  const web = new URL("https://bookser.airl.kz/");
  const ios = new URL("capacitor://localhost/");
  const localIndex = new URL("/index.html", ios);
  assert.equal(startWithIntro(localIndex), true);
  assert.equal(startWithIntro(new URL("/index.html", web)), false);
  assert.equal(startWithIntro(new URL("/index.html?code=123", ios)), false);
  assert.equal(startWithIntro(ios), true);
  assert.equal(startWithIntro(web), true);
  assert.equal(startWithIntro(new URL("?lang=kk&utm_source=share", web)), true);
  for (const path of ["/profiles", "/home?profile=kid", "/read/book", "/guest-transfer", "/?code=123", "/?profile=kid", "/#start", "/intro?lang=en"]) {
    assert.equal(startWithIntro(new URL(path, web)), false, path);
  }
  assert.equal(startWithIntro(new URL("https://readai-4f87b.web.app/")), false);
  session.set("bookser.google-redirect", "apple");
  assert.equal(startWithIntro(web), false);
  session.clear();
  local.set("bookser.onboarding", "off");
  assert.equal(startWithIntro(ios), false);
  local.clear();
  assert.equal(startWithIntro(ios), true);
  markIntroSeen();
  session.clear();
  assert.equal(startWithIntro(localIndex), false);
  assert.equal(startWithIntro(ios), false);
  assert.equal(startWithIntro(web), false);
  markIntroSeen();
  local.clear();
  assert.equal(startWithIntro(web), false, "private window keeps a session fallback");
});


test("small screens use actual picture pixels and reserve 720p for data saving", () => {
  assert.equal(storyProfile(436, 3), "uhd");
  assert.equal(storyProfile(470, 2), "hq");
  assert.equal(storyProfile(440, 3, {effectiveType:"3g"}), "lite");
  assert.equal(storyProfile(440, 3, {saveData:true}), "lite");
  assert.equal(storyProfile(440, 3, {saveData:true}, true), "ios");
});
