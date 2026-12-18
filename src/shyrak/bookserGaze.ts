// Positions are expressed in eye radii. A look is a short movement followed by
// a longer fixation, independent of the length and frame rate of the backdrop.
export type GazeMood = "idle" | "thinking" | "speaking" | "happy" | "sleepy";
type Look = readonly [x: number, y: number, hold: number];
const looks: Record<GazeMood, readonly Look[]> = {
  idle: [[0, 0, 2], [.88, .08, 1.5], [.68, -.61, 1.1], [0, 0, 2.2], [-.95, -.24, 1.75], [-.48, .62, 1.3], [.05, .74, .8], [0, 0, 2.3], [.86, .42, 1.6], [0, -.52, 1.2], [-.78, .16, 1.6]],
  thinking: [[-.7, -.78, 1.45], [0, -.88, 1.3], [.8, -.47, 1.7], [0, .04, 2.1]],
  speaking: [[0, 0, 2.2], [.41, -.22, .8], [0, 0, 2.9], [-.42, .28, 1.1]],
  happy: [[0, 0, 1.4], [.8, -.65, .85], [.2, -.82, .75], [0, 0, 2], [-.7, -.44, 1.3]],
  sleepy: [[0, .55, 3], [-.33, .57, 2.4], [.22, .42, 3.2]],
};
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export function createGaze() {
  let mood: GazeMood = "idle", step = 0, elapsed = 0, lookTime = 0;
  let fromX = 0, fromY = 0, x = 0, y = 0, travel = .32;
  let focusX = 0, focusY = 0, focusTime = 0;
  const state = { x: 0, y: 0 };
  function next(m: GazeMood, index: number) {
    fromX = x; fromY = y; step = index; mood = m; elapsed = 0;
    const [tx, ty] = looks[mood][step];
    travel = .24 + .21 * Math.hypot(tx - x, ty - y);
  }
  return {
    target(dx: number, dy: number) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      focusX = clamp(dx); focusY = clamp(dy); focusTime = 1.65;
    },
    advance(request: GazeMood, delta: number) {
      const dt = Math.min(.1, Math.max(0, delta));
      if (request !== mood) next(request, 0);
      lookTime += dt;
      elapsed += dt;
      if (elapsed >= travel + looks[mood][step][2]) next(mood, (step + 1) % looks[mood].length);
      const [tx, ty] = looks[mood][step], progress = ease(Math.min(1, elapsed / travel));
      x = fromX + (tx - fromX) * progress;
      y = fromY + (ty - fromY) * progress;
      focusTime = Math.max(0, focusTime - dt);
      const focus = ease(Math.min(1, focusTime / .58));
      const rate = 1 - Math.exp(-dt * (focus ? 10 : 14));
      // Let the gaze settle. The two eyes always track the same point.
      state.x += (clamp(x + (focusX - x) * focus + .024 * Math.sin(lookTime * 2.7)) - state.x) * rate;
      state.y += (clamp(y + (focusY - y) * focus + .021 * Math.sin(lookTime * 1.93)) - state.y) * rate;
      return state;
    },
  };
}

/** Keep both pupils in the tilted whites, including diagonal glances. */
export function pupilOffset(x: number, y: number, right: boolean) {
  const u = x * .425 + (right ? -.115 : .115);
  const v = y * .39 + .025;
  const scale = Math.max(1, Math.hypot(u, v) / .55);
  return { x: u / scale, y: v / scale };
}
