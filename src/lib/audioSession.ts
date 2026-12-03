/**
 * iPhone/iPad: Web Audio is silenced by the ring/silent switch unless the page declares that it
 * plays media (Safari 16.4+ `navigator.audioSession`). Shyraq's voice was mute on phones in
 * silent mode. While the microphone is open the session must be "play-and-record".
 */
type Session = { type: string };
let recording = false;

function session(): Session | undefined {
  try { return (navigator as Navigator & { audioSession?: Session }).audioSession; } catch { return undefined; }
}

export function useForPlayback() {
  const audio = session();
  if (audio && !recording) try { audio.type = "playback"; } catch { /* Older Safari. */ }
}

export function useForRecording(on: boolean) {
  recording = on;
  const audio = session();
  if (audio) try { audio.type = on ? "play-and-record" : "playback"; } catch { /* Older Safari. */ }
}
