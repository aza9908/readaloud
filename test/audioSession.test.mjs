import { test } from "node:test";
import assert from "node:assert/strict";

// iPhone: every microphone stream needs a "play-and-record" session, and playback returns after.
test("the audio session records while any microphone stream is open, then returns to playback", async () => {
  const audioSession = { type: "auto" };
  const makeTrack = () => { const t = new EventTarget(); t.stop = () => {}; return t; };
  let fail = false;
  const fake = { audioSession, mediaDevices: { getUserMedia: async constraints => {
    if (fail) throw new Error("denied");
    assert.equal(audioSession.type, constraints.audio ? "play-and-record" : audioSession.type, "set before the stream opens");
    const tracks = constraints.audio ? [makeTrack()] : [];
    return { getAudioTracks: () => tracks };
  } } };
  Object.defineProperty(globalThis, "navigator", { value: fake, configurable: true });
  const { installAudioSession, useForPlayback, useForRecording } = await import("../src/lib/audioSession.ts");
  installAudioSession();

  useForPlayback();
  assert.equal(audioSession.type, "playback");

  const first = await navigator.mediaDevices.getUserMedia({ audio: true });
  const second = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  useForPlayback(); // a tap sound while recording must not close the recording session
  assert.equal(audioSession.type, "play-and-record");
  first.getAudioTracks()[0].stop();
  assert.equal(audioSession.type, "play-and-record", "one stream is still open");
  second.getAudioTracks()[0].stop();
  second.getAudioTracks()[0].stop(); // stopping twice counts once
  assert.equal(audioSession.type, "playback");

  // A stream ended by the system (call, unplugged headset) releases too.
  const third = await navigator.mediaDevices.getUserMedia({ audio: true });
  third.getAudioTracks()[0].dispatchEvent(new Event("ended"));
  assert.equal(audioSession.type, "playback");

  // A denied microphone does not leave the session stuck in recording.
  fail = true;
  await assert.rejects(navigator.mediaDevices.getUserMedia({ audio: true }));
  assert.equal(audioSession.type, "playback");
  fail = false;

  useForRecording(true); assert.equal(audioSession.type, "play-and-record");
  useForRecording(false); assert.equal(audioSession.type, "playback");
});

// The talk with Shyraq holds play-and-record for the whole conversation: live reading stopping
// (its own hold) must not drop it, and the session returns to playback only when both let go.
test("named holds: one caller cannot release another's recording session", async () => {
  const audioSession = { type: "auto" };
  Object.defineProperty(globalThis, "navigator", { value: { audioSession, mediaDevices: {} }, configurable: true });
  const { useForRecording, useForPlayback, reapplyAudioSession } = await import("../src/lib/audioSession.ts?named");
  useForRecording(true, "talk");
  useForRecording(true, "reading");
  useForRecording(false, "reading");
  useForPlayback(); // Shyraq starts speaking
  assert.equal(audioSession.type, "play-and-record", "the talk still holds it");
  audioSession.type = "playback"; // iOS reset it in the background
  reapplyAudioSession();
  assert.equal(audioSession.type, "play-and-record");
  useForRecording(false, "talk");
  assert.equal(audioSession.type, "playback");
});
