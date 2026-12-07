// Pitch normalisation for high voices (an experiment for children's speech, BOOKSER_PITCH_NORMALIZE).
// The fundamental frequency of the window is estimated on its voiced frames; only when it is high
// (a child's voice, not an adult's) is the window lowered by a few semitones before decoding.
// The shift keeps the duration, so token timestamps stay valid for the original audio.
const SAMPLE_RATE = 16000;

/**
 * Median F0 (Hz) over the voiced 40 ms frames of the window, or 0 when there is too little voice.
 * Normalised autocorrelation in the 70–500 Hz range; a frame counts as voiced when its energy is
 * well above the window's quiet and the autocorrelation peak is clear.
 */
function estimateF0(samples, rate = SAMPLE_RATE) {
  const size = Math.round(rate * 0.04), hop = Math.round(rate * 0.02);
  const minLag = Math.floor(rate / 500), maxLag = Math.ceil(rate / 70);
  const energies = [];
  for (let at = 0; at + size <= samples.length; at += hop) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += samples[i] * samples[i];
    energies.push(sum / size);
  }
  if (!energies.length) return 0;
  const sorted = [...energies].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const peak = sorted[sorted.length - 1];
  const threshold = Math.max(1e-5, Math.min(floor * 6, peak * 0.5), peak * 0.05);
  const pitches = [];
  // At most 30 voiced frames, spread over the window: enough for a median, cheap enough per request.
  const voicedFrames = energies.map((energy, f) => energy >= threshold ? f : -1).filter(f => f >= 0);
  const stride = Math.max(1, voicedFrames.length / 30);
  for (let n = 0; n < voicedFrames.length; n += stride) {
    const f = voicedFrames[Math.floor(n)];
    const at = f * hop;
    if (at + size + maxLag > samples.length) break;
    let best = 0, bestLag = 0;
    const correlations = new Float64Array(maxLag + 2);
    for (let lag = minLag; lag <= maxLag + 1; lag++) {
      let cross = 0, a = 0, b = 0;
      for (let i = at; i < at + size; i += 2) {
        const x = samples[i], y = samples[i + lag];
        cross += x * y; a += x * x; b += y * y;
      }
      correlations[lag] = cross / Math.sqrt(a * b + 1e-12);
    }
    for (let lag = minLag + 1; lag <= maxLag; lag++) {
      const value = correlations[lag];
      if (value > best && value >= correlations[lag - 1] && value >= correlations[lag + 1]) { best = value; bestLag = lag; }
    }
    if (best < 0.6 || !bestLag) continue;
    // Prefer the shortest lag whose peak is nearly as strong (avoids picking a period multiple).
    for (let lag = minLag + 1; lag < bestLag; lag++) {
      const value = correlations[lag];
      if (value >= 0.9 * best && value >= correlations[lag - 1] && value >= correlations[lag + 1]) { bestLag = lag; break; }
    }
    const a = correlations[bestLag - 1], b = correlations[bestLag], c = correlations[bestLag + 1];
    const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
    pitches.push(rate / (bestLag + Math.max(-0.5, Math.min(0.5, shift))));
  }
  if (pitches.length < 5) return 0;
  pitches.sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)];
}

/** Linear resampling of a signal to `length` samples. */
function resample(samples, length) {
  const out = new Float32Array(length);
  const step = (samples.length - 1) / Math.max(1, length - 1);
  for (let i = 0; i < length; i++) {
    const x = i * step, k = Math.floor(x), f = x - k;
    out[i] = samples[k] * (1 - f) + (samples[k + 1] ?? samples[k]) * f;
  }
  return out;
}

/** WSOLA time-scale change to `length` samples, keeping the pitch. */
function stretch(samples, length, rate = SAMPLE_RATE) {
  const size = Math.round(rate * 0.03), half = size >> 1, search = Math.round(rate * 0.008);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
  const out = new Float32Array(length + size);
  const norm = new Float32Array(length + size);
  const ratio = samples.length / Math.max(1, length);
  let previous = 0;
  for (let outAt = 0; outAt < length; outAt += half) {
    const nominal = Math.round(outAt * ratio);
    let source = nominal;
    if (outAt > 0) {
      // Continue the waveform of the previous grain: best match within ±search samples.
      const natural = previous + half;
      let best = -Infinity;
      for (let delta = -search; delta <= search; delta += 2) {
        const candidate = nominal + delta;
        if (candidate < 0 || candidate + size > samples.length) continue;
        let score = 0;
        for (let i = 0; i < half; i += 2) score += samples[candidate + i] * (samples[natural + i] ?? 0);
        if (score > best) { best = score; source = candidate; }
      }
    }
    source = Math.max(0, Math.min(samples.length - size, source));
    for (let i = 0; i < size; i++) {
      out[outAt + i] += (samples[source + i] ?? 0) * window[i];
      norm[outAt + i] += window[i];
    }
    previous = source;
  }
  const result = new Float32Array(length);
  for (let i = 0; i < length; i++) result[i] = norm[i] > 1e-3 ? out[i] / norm[i] : out[i];
  return result;
}

/**
 * Shifts the pitch (and the formants with it) by `semitones`, keeping the duration: resample to a
 * longer or shorter signal, then WSOLA back to the original length (the same as ffmpeg's
 * asetrate + atempo, which made the child-like test voices).
 */
function shiftPitch(samples, semitones, rate = SAMPLE_RATE) {
  if (!semitones || samples.length < rate * 0.05) return samples;
  const factor = 2 ** (semitones / 12);
  const longer = resample(samples, Math.max(2, Math.round(samples.length / factor)));
  return stretch(longer, samples.length, rate);
}

/**
 * BOOKSER_PITCH_NORMALIZE: "0"/"off" (default) does nothing; "auto" lowers a high voice by 3
 * semitones; "auto:S" by S semitones; "auto:S:HZ" sets the F0 trigger too (default 235 Hz).
 */
function pitchSetting(value = process.env.BOOKSER_PITCH_NORMALIZE) {
  const match = /^auto(?::(\d+(?:\.\d+)?))?(?::(\d+))?$/u.exec(String(value ?? "").trim());
  if (!match) return undefined;
  return { semitones: Number(match[1] ?? 3), above: Number(match[2] ?? 235) };
}

/** The window as the decoder should hear it, and what was decided (F0 estimate, shift applied). */
function normalizePitch(samples, setting) {
  if (!setting?.semitones) return { samples, f0: 0, shifted: 0 };
  const f0 = estimateF0(samples);
  if (!(f0 > setting.above)) return { samples, f0, shifted: 0 };
  return { samples: shiftPitch(samples, -setting.semitones), f0, shifted: -setting.semitones };
}

module.exports = { estimateF0, shiftPitch, pitchSetting, normalizePitch, stretch, resample };
