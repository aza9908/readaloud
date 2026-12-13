// One isolated word from the Kazakh voice, before atempo stretches it. The
// source sometimes contains a second, much quieter exhalation or a click.
// Locate the last sustained speech, never the first pause inside the word.
// Input is mono 16 kHz, signed 16-bit PCM. Return seconds, or null to use the
// existing silence trim when the signal is too short or faint to judge.
function kazakhWordEnd(samples, word) {
  const frame = 160; // 10 ms
  const power = new Float64Array(Math.floor(samples.length / frame));
  let peak = 0;
  for (let i = 0; i < power.length; i++) {
    let sum = 0;
    for (let j = i * frame; j < (i + 1) * frame; j++) sum += samples[j] ** 2;
    power[i] = sum / frame;
    // Require two neighbouring frames so a click cannot set the reference.
    if (i) peak = Math.max(peak, Math.min(power[i - 1], power[i]));
  }
  if (peak < 100 ** 2) return null;

  const speech = peak * 10 ** (-22 / 10);
  let end = power.length;
  while (end > 1 && Math.min(power[end - 2], power[end - 1]) < speech) end--;
  if (end < 12) return null;

  // Keep a soft release connected to the vowel. A final stop can have a
  // closure before its burst, fricatives can be quiet throughout, and ң can
  // fade all the way down to the -60 dBFS floor used by NASAL_END.
  const stop = /[қктпбдгцч]$/iu.test(word);
  const noisy = stop || /[сзшжщфвхһғ]$/iu.test(word);
  const floor = /ң$/iu.test(word) ? 33 ** 2 : peak * 10 ** ((noisy ? -35 : -29) / 10);
  // Bridge the initial closure only once, not another pause after the burst.
  const closure = stop ? end + 14 : end;
  const gap = noisy ? 5 : 2;
  for (let i = end; i < power.length && i <= Math.max(closure, end + gap); i++) {
    if (power[i] >= floor) end = i + 1;
  }

  // Room for the natural decay, including a short fade into digital silence.
  return Math.min(samples.length / 16000, (end + 6) / 100);
}

module.exports = { kazakhWordEnd };
