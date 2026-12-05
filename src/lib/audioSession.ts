/**
 * iPhone/iPad audio session (Safari 16.4+ `navigator.audioSession`).
 *
 * Two rules of iOS meet here:
 *  - Web Audio is silenced by the ring/silent switch unless the page declares "playback",
 *    so Shyraq's voice was mute on phones in silent mode.
 *  - A "playback" session cannot record: the microphone gives silence or fails. Every use of the
 *    microphone (live reading, warm-up words, retelling, sound practice, voice chat) therefore
 *    needs "play-and-record" for as long as a microphone stream is open.
 *
 * installAudioSession() wraps getUserMedia once, so no caller can forget: the session switches to
 * recording before any microphone stream opens and returns to playback when the last one closes.
 */
type Session = { type: string };
let live = 0;        // microphone streams currently open
/** Callers that asked for recording explicitly (useForRecording), by name: one cannot release another's hold. */
const holders = new Set<string>();
let installed = false;

function session(): Session | undefined {
  try { return (navigator as Navigator & { audioSession?: Session }).audioSession; } catch { return undefined; }
}

function apply() {
  const audio = session();
  if (!audio) return;
  const type = live > 0 || holders.size > 0 ? "play-and-record" : "playback";
  if (audio.type !== type) try { audio.type = type; } catch { /* Older Safari. */ }
}

/** Call before playing sound from a tap: declares media playback unless the microphone is open. */
export function useForPlayback() { apply(); }

/**
 * Hold the recording session open explicitly (the microphone wrapper already covers streams).
 * Each caller holds under its own name, so live reading stopping cannot drop the session the
 * talk with Shyraq still needs, and the talk holds it from its first tap to its last word.
 */
export function useForRecording(on: boolean, holder = "default") {
  if (on) holders.add(holder); else holders.delete(holder);
  apply();
}

/** Re-declare the session (after the page comes back from the background, where iOS may reset it). */
export function reapplyAudioSession() { apply(); }

/** Install once at startup. Safe everywhere: does nothing where the API is missing. */
export function installAudioSession() {
  if (installed) return;
  installed = true;
  const devices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!devices?.getUserMedia) return;
  const open = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
    const wantsMicrophone = !!constraints?.audio;
    if (wantsMicrophone) { live++; apply(); }
    let stream: MediaStream;
    try { stream = await open(constraints); }
    catch (error) {
      if (wantsMicrophone) { live = Math.max(0, live - 1); apply(); }
      throw error;
    }
    if (wantsMicrophone) {
      const tracks = stream.getAudioTracks();
      let remaining = tracks.length;
      const release = () => { live = Math.max(0, live - 1); apply(); };
      if (!remaining) release();
      for (const track of tracks) {
        let ended = false;
        const end = () => { if (ended) return; ended = true; if (--remaining === 0) release(); };
        const stop = track.stop.bind(track);
        track.stop = () => { stop(); end(); };
        track.addEventListener("ended", end);
      }
    }
    return stream;
  };
}
