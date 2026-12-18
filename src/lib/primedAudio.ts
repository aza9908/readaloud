/**
 * The sound of the next screen, woken inside the tap that opens it. iPhone starts an AudioContext
 * only in a tap, and «Слушать» is tapped one screen before Bookser starts reading.
 */
import { useForPlayback } from "./audioSession";
import { prepareWaveRecorder } from "./recordWave";

let primed: AudioContext | undefined;
export function primeAudio() {
  useForPlayback();
  if (!primed || primed.state === "closed") primed = prepareWaveRecorder();
}
/** Hands the context over once; its new owner closes it. */
export function takePrimedAudio(): AudioContext | undefined {
  const audio = primed;
  primed = undefined;
  return audio && audio.state !== "closed" ? audio : undefined;
}
export function dropPrimedAudio() { void takePrimedAudio()?.close().catch(() => {}); }
