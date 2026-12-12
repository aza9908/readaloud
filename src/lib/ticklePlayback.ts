/**
 * Play inside the gesture, including on iOS. The callback returns the microphone
 * to the conversation on every exit path, including a blocked or stalled clip.
 */
export function playTickle(clip: HTMLAudioElement, done: (played: boolean, blocked: boolean) => void) {
  let settled = false;
  let played = false;
  function finish(blocked = false) {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    clip.onplaying = clip.onended = clip.onpause = clip.onerror = null;
    clip.pause();
    done(played, blocked);
  }
  const timeout = setTimeout(() => finish(), 4200);
  clip.onplaying = () => { played = true; };
  clip.onended = clip.onpause = clip.onerror = () => finish();
  try {
    void clip.play().catch(error => finish(error?.name === "NotAllowedError"));
  } catch {
    finish();
  }
  return () => finish();
}
