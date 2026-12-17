/**
 * Campfire crackle. Plays the clean 24-second crackle loop (public/shyrak/fire-loop.*, synthesised offline
 * by scripts/shyrak-media/fire_synth.py), otherwise a seamless 6-second loop synthesised once with WebAudio (a low rumble of filtered noise plus
 * random crackles). Starts only after a user gesture, never while a microphone is open: callers
 * pass `hold` while reading or talking, and the sound fades out at once.
 */
import { SHYRAK_ASSETS } from "./assets";

let ctx: AudioContext | undefined;
let gain: GainNode | undefined;
let source: AudioBufferSourceNode | undefined;
let loading: Promise<void> | undefined;

function synthesise(c: AudioContext): AudioBuffer {
  const seconds = 6, rate = c.sampleRate, n = seconds * rate;
  const buffer = c.createBuffer(2, n, rate);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let brown = 0;
    for (let i = 0; i < n; i++) {
      brown = (brown + .02 * (random() * 2 - 1)) / 1.02;
      // Breathing roar, periodic over the loop so it joins without a seam.
      const swell = .55 + .45 * Math.sin(2 * Math.PI * i / n * 3 + ch);
      data[i] = brown * 2.2 * swell;
    }
    // Crackles: short decaying clicks, more near the start of each pop cluster.
    const pops = 70 + ch * 9;
    for (let k = 0; k < pops; k++) {
      const at = Math.floor(random() * (n - rate * .05));
      const len = Math.floor(rate * (.004 + random() * .02));
      const amp = .15 + random() * .5;
      for (let j = 0; j < len; j++) data[at + j] += (random() * 2 - 1) * amp * Math.exp(-j / (len / 4));
    }
    // Fade the loop edges into each other.
    const edge = Math.floor(rate * .05);
    for (let j = 0; j < edge; j++) { const w = j / edge; data[j] *= w; data[n - 1 - j] *= w; }
  }
  return buffer;
}

async function prepare() {
  if (loading) return loading;
  loading = (async () => {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    let buffer: AudioBuffer | undefined;
    // The recorded crackle: the first file this browser fetches and decodes.
    for (const file of SHYRAK_ASSETS.fireAudio) {
      try {
        const response = await fetch(file);
        if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("audio")) continue;
        buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        break;
      } catch { /* next format */ }
    }
    buffer ??= synthesise(ctx);
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start();
  })();
  return loading;
}

/** Fade the fire to `on`. Call from a user gesture the first time. */
export async function setFire(on: boolean, volume = .22) {
  if (!on && !ctx) return;
  await prepare();
  if (!ctx || !gain) return;
  if (on && ctx.state === "suspended") await ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setTargetAtTime(on ? volume : 0, now, on ? .4 : .05);
  if (!on) window.setTimeout(() => { if (gain && gain.gain.value < .01) void ctx?.suspend().catch(() => {}); }, 400);
}

const KEY = "bookser.shyrak.sound";
export const soundWanted = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export const saveSoundWanted = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* private mode */ } };
