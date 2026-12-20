type Slot = { x: number; y: number; width: number; height: number };

/** A continuous hand-off only across the space between two words on one line.
 * Both edges stay inside the old gap and the current word. In particular,
 * the backing under white letters never lags behind the word itself. */
export function handoff(from: Slot, to: Slot, intervalMs: number, burst: boolean) {
  const gap = to.x - from.x - from.width;
  if (Math.abs(from.y - to.y) > 2 || Math.abs(from.height - to.height) > 2 ||
      gap < -1 || gap > to.height * .85 || to.width <= 0) return null;
  const duration = burst ? 48 : Math.min(100, Math.max(48, Math.round(intervalMs * .32)));
  return { scale: 1 + Math.max(0, gap) / to.width, duration };
}

/** One backing for the active page. No speech timers or word selection live here. */
export class FocusGlide {
  private el?: HTMLElement;
  private target?: HTMLElement;
  private slot?: Slot;
  private watch?: ResizeObserver;
  private frame?: number;
  private lastStep?: number;
  private animation?: Animation;

  dispose() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.watch?.disconnect();
    this.animation?.cancel();
    this.target?.removeAttribute("data-glide");
    this.el?.remove();
    this.target = this.slot = this.el = this.lastStep = undefined;
  }

  // React can attach refs before the page has its final geometry. Only those
  // initial measurements wait for a frame, never an in-flight desktop step.
  show(target: HTMLElement, liveStep: boolean, burst: boolean) {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    const desktop = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
    // A live step already has a laid-out word. Scheduling another frame on
    // touch screens left the underline behind the new word for one refresh.
    if (liveStep) {
      this.position(target, true, desktop, burst);
    } else {
      this.frame = requestAnimationFrame(() => {
        this.frame = undefined;
        this.position(target, liveStep, desktop, burst);
      });
    }
  }

  private position(target: HTMLElement, liveStep: boolean, desktop: boolean, burst: boolean) {
    if (!target.isConnected || !target.classList.contains("word-current")) return;
    const canvas = target.closest<HTMLElement>(".reading-canvas");
    if (!canvas) return;
    if (!this.el || this.el.parentElement !== canvas) {
      this.dispose();
      this.el = document.createElement("div");
      this.el.className = "focus-glide";
      this.el.setAttribute("aria-hidden", "true");
      canvas.prepend(this.el);
      canvas.classList.add("has-focus-glide");
      if (typeof ResizeObserver !== "undefined") {
        this.watch = new ResizeObserver(() => {
          if (this.target) this.position(this.target, false, false, false);
        });
        this.watch.observe(canvas);
      }
    }
    const el = this.el, previous = this.target, old = this.slot;
    if (previous !== target) {
      if (previous) this.watch?.unobserve(previous);
      previous?.removeAttribute("data-glide");
      this.target = target;
      this.watch?.observe(target);
    }
    const fragments = target.getClientRects();
    // An inline highlight follows a wrapped word's fragments without
    // covering text between them. Recheck after zoom or rotation.
    if (fragments.length !== 1 || !fragments[0].width) {
      this.animation?.cancel();
      this.slot = undefined;
      target.removeAttribute("data-glide");
      return;
    }
    const box = canvas.getBoundingClientRect(), rect = fragments[0];
    const x = rect.left - box.left - canvas.clientLeft, y = rect.top - box.top - canvas.clientTop;
    const { width, height } = rect;
    // observe() also sends an initial notification. It must not restart an animation.
    if (previous === target && old && old.x === x && old.y === y && old.width === width && old.height === height) return;
    this.animation?.cancel();
    const slot = this.slot = { x, y, width, height };
    const at = 'translate(' + x + 'px, ' + y + 'px)';
    el.style.width = width + 'px';
    el.style.height = height + 'px';
    el.style.transform = at;
    target.setAttribute("data-glide", "");
    if (!liveStep || !old || !previous || previous === target || !el.animate ||
        Number(previous.dataset.wordIndex) + 1 !== Number(target.dataset.wordIndex) ||
        previous.matches(".word-error,.word-skipped") || target.matches(".word-error,.word-skipped") ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      this.lastStep = undefined;
      return;
    }
    const now = performance.now();
    const flow = handoff(old, slot, this.lastStep === undefined ? 260 : now - this.lastStep, burst);
    this.lastStep = now;
    if (!flow) {
      // Never sweep backwards across a line break.
      this.animation = el.animate([{ opacity: .86 }, { opacity: 1 }], { duration: 48 });
      return;
    }
    const scale = desktop ? flow.scale : 1 + Math.min(.18, 7 / width);
    const start = at + " scaleX(" + scale + ")";
    this.animation = el.animate([
      { transform: start, backgroundPosition: "100% 0" },
      { transform: at, backgroundPosition: "0% 0" },
    ], { duration: desktop || burst ? flow.duration : 58, easing: "cubic-bezier(.19,.55,.35,1)" });
  }
}
