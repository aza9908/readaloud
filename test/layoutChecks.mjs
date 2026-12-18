// Layout checks shared by the browser suite (test/layout.browser.mjs) and the screenshot sweep
// (screens/ui-spacing.mjs). Everything runs inside the page on the live layout:
//
// - covered:  an interactive element that another visible element paints over. Fixed and sticky
//             chrome (headers, tab bars, the floating reading button) only counts when scrolling
//             cannot move the element out from under it. With a modal open only the dialog counts.
// - tight:    two controls stacked in the reader's control panel closer than `minGap` px, measured
//             from the bottom of the lower 3D edge (box-shadow y offset) to the next control.
// - callouts: a landing callout pill reaching into the phone mockup's screen content
//             deeper than a thin edge strip (`strip`, 12 px), overlapping another callout, or leaving
//             the viewport. The frame, bezel, status bar and home indicator may be covered.
// - small:    touch targets under 44 px (an invisible ::after hit area counts).
// - clipped:  a label inside a control cut off or shortened with an ellipsis.
// - stacked:  any two buttons stacked closer than `minGap` px anywhere (3D edge included).
//
// The first three fail the suite; small, clipped and stacked are reported for review.

/** @param {import("playwright-core").Page} page */
export async function layoutIssues(page, { minGap = 8, minTarget = 44, strip = 12 } = {}) {
  // Make every element hit-testable for the duration of the check, so decorative overlays that
  // have pointer-events: none (the landing callouts did) are still found when they cover a control.
  const style = await page.addStyleTag({ content: "*, *::before, *::after { pointer-events: auto !important; }" });
  try {
    return await page.evaluate(({ minGap, minTarget, strip }) => {
      const out = { covered: [], tight: [], callouts: [], small: [], clipped: [], stacked: [] };
      const describe = el => {
        const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 40);
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
        return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${name ? ` «${name}»` : ""}`;
      };
      const visible = el => {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return false;
        if (el.closest("details:not([open])") && !el.closest("summary")) return false;
        if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) return false;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
        }
        return true;
      };
      const paints = el => {
        if (/^(IMG|SVG|CANVAS|VIDEO|PICTURE|INPUT|TEXTAREA|SELECT|svg)$/i.test(el.tagName)) return true;
        const s = getComputedStyle(el);
        const alpha = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return c === "transparent" ? 0 : 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
        if (alpha(s.backgroundColor) > 0.05 || s.backgroundImage !== "none") return true;
        if (parseFloat(s.borderTopWidth) > 0 && alpha(s.borderTopColor) > 0.05) return true;
        return [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      };
      // The part of an element its scrolling ancestors actually show.
      const clipRect = el => {
        let { left, top, right, bottom } = el.getBoundingClientRect();
        left = Math.max(left, 0); top = Math.max(top, 0); right = Math.min(right, innerWidth); bottom = Math.min(bottom, innerHeight);
        for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (/(auto|scroll|hidden|clip)/.test(s.overflow + s.overflowX + s.overflowY)) {
            const r = n.getBoundingClientRect();
            left = Math.max(left, r.left); top = Math.max(top, r.top); right = Math.min(right, r.right); bottom = Math.min(bottom, r.bottom);
          }
        }
        return { left, top, right, bottom };
      };
      const chromeOf = el => {
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
          const p = getComputedStyle(n).position;
          if (p === "fixed" || p === "sticky") return n;
        }
        return null;
      };
      const scroller = document.scrollingElement || document.documentElement;
      const maxScroll = scroller.scrollHeight - innerHeight;
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].filter(visible);
      const modal = dialogs.at(-1) || null;
      const interactive = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="link"]')]
        .filter(el => visible(el) && !el.closest('[aria-hidden="true"]:not(.reader-go-float)') && !el.closest(".sr-only"))
        .filter(el => !modal || modal.contains(el));

      for (const el of interactive) {
        const r = el.getBoundingClientRect();
        const c = clipRect(el);
        if (c.right - c.left < 4 || c.bottom - c.top < 4) continue;
        const points = [[.5, .5], [.25, .3], [.75, .3], [.25, .7], [.75, .7]]
          .map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy])
          .filter(([x, y]) => x > c.left && x < c.right && y > c.top && y < c.bottom);
        let hits = 0, by = null;
        for (const [x, y] of points) {
          const hit = document.elementFromPoint(x, y);
          if (!hit || el === hit || el.contains(hit) || hit.contains(el)) continue;
          if (hit.tagName === "LABEL" && (hit.control === el)) continue;
          // Only something that paints counts: walk from the hit up to the first common ancestor.
          let painter = null;
          for (let n = hit; n && !n.contains(el); n = n.parentElement) if (paints(n)) { painter = n; break; }
          if (!painter) continue;
          const chrome = chromeOf(painter);
          if (chrome && chrome !== chromeOf(el)) {
            const cr = chrome.getBoundingClientRect();
            const scrolled = scroller.scrollTop;
            // Under a top bar: scrolling up shows it. Under a bottom bar (a sticky panel may float a
            // little above the edge): scrolling down shows it.
            const lower = (cr.top + cr.bottom) / 2 > innerHeight / 2;
            if (!lower && scrolled >= cr.bottom - r.top) continue;
            if (lower && maxScroll - scrolled >= r.bottom - cr.top) continue;
          }
          hits++; by = painter;
        }
        if (hits >= 2 || (hits && points.length <= 2)) out.covered.push(`${describe(el)} under ${describe(by)}`);
      }

      // Touch targets and clipped labels.
      for (const el of interactive) {
        if (el.disabled && el.closest(".landing-store")) continue;
        // Words in the book's text are taps on the text itself, and a control inside a <label> uses the label.
        if (el.matches(".karaoke-word, [data-word-index]") || el.closest("label")) continue;
        const r = el.getBoundingClientRect();
        let w = r.width, h = r.height;
        const after = getComputedStyle(el, "::after");
        if (after.content !== "none" && after.position === "absolute") {
          const px = v => (v.endsWith("px") ? parseFloat(v) : 0);
          h += Math.max(0, -px(after.top)) + Math.max(0, -px(after.bottom));
          w += Math.max(0, -px(after.left)) + Math.max(0, -px(after.right));
        }
        const inline = el.tagName === "A" && getComputedStyle(el).display === "inline";
        if (!inline && (w < minTarget - .5 || h < minTarget - .5)) out.small.push(`${describe(el)} ${Math.round(w)}x${Math.round(h)}`);
        for (const n of [el, ...el.querySelectorAll("*")]) {
          if (n.closest("svg") || n.clientWidth <= 2 || !visible(n)) continue;
          if (![...n.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())) continue;
          // A line clamp on a description is a deliberate preview, not a cut label.
          if (getComputedStyle(n).webkitLineClamp !== "none") continue;
          if (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).overflowY !== "visible")
            out.clipped.push(`${describe(n)} ${n.scrollWidth}>${n.clientWidth}`);
        }
      }

      // The depth of a 3D edge: a hard (unblurred) box-shadow below the element.
      const shadowDrop = el => {
        let drop = 0;
        for (const part of getComputedStyle(el).boxShadow.split(/,(?![^(]*\))/)) {
          if (/inset/.test(part)) continue;
          const m = part.match(/(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px(?:\s+(-?[\d.]+)px)?/);
          if (m && parseFloat(m[3]) <= 1) drop = Math.max(drop, parseFloat(m[2]) + parseFloat(m[4] || 0));
        }
        return drop;
      };
      // Anywhere: two buttons stacked one above the other closer than 8 px (edge included). Reported.
      const buttons = interactive.filter(el => el.matches("button, a[href], [role=button]") && !el.matches(".karaoke-word, [data-word-index]"))
        .map(el => { const r = el.getBoundingClientRect(); return { el, left: r.left, right: r.right, top: r.top, bottom: r.bottom + shadowDrop(el), width: r.width }; });
      out.stacked = [];
      for (const a of buttons) for (const b of buttons) {
        if (a === b || a.el.contains(b.el) || b.el.contains(a.el) || b.top <= a.top) continue;
        // A fixed header or tab bar over scrolled content is the covered check's business.
        if (chromeOf(a.el) !== chromeOf(b.el)) continue;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (overlapX < Math.min(a.width, b.width) / 2) continue;
        const gap = b.top - a.bottom;
        if (gap < minGap && gap > -40) out.stacked.push(`${describe(a.el)} → ${describe(b.el)} ${Math.round(gap * 10) / 10}px`);
      }
      out.stacked = [...new Set(out.stacked)];

      // The reader's control panel: stacked controls keep their distance, 3D edge included.
      const panel = document.querySelector(".reader-controls");
      if (panel && visible(panel) && !modal) {
        const controls = [...panel.querySelectorAll("button, .reader-page-rewards")].filter(visible)
          .filter(el => !el.closest(".reader-guide") || el.matches(".reader-guide > button, .reader-guide .guide-chat"))
          .map(el => { const r = el.getBoundingClientRect(); return { el, left: r.left, right: r.right, top: r.top, bottom: r.bottom + shadowDrop(el) }; });
        for (const a of controls) for (const b of controls) {
          if (a === b || a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          if (overlapX < 8 || b.top < a.top + 1) continue;
          if (a.top >= b.top) continue;
          // Only the nearest control below a counts.
          const between = controls.some(c => c !== a && c !== b && c.top >= a.bottom - 1 && c.bottom <= b.top + 1 && Math.min(c.right, a.right) - Math.max(c.left, a.left) > 8);
          if (between) continue;
          const gap = b.top - a.bottom;
          if (gap < minGap) out.tight.push(`${describe(a.el)} → ${describe(b.el)} ${Math.round(gap * 10) / 10}px`);
        }
      }

      // Landing: callouts stand at the sides of the phone. They may cover the frame, the bezel, the drawn
      // status bar and home indicator and a strip at the very edge of the sample, never the app's
      // text, buttons or Shyraq inside it, never each other, and never leave the viewport.
      const screen = document.querySelector(".phone-screen");
      if (screen && visible(screen)) {
        const s = screen.getBoundingClientRect();
        if (screen.scrollWidth > screen.clientWidth + 1) out.callouts.push("Reading sample overflows the phone screen");
        const content = { left: s.left + strip, top: s.top + strip, right: s.right - strip, bottom: s.bottom - strip };
        const overlap = (a, b) => [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)];
        const chips = [...document.querySelectorAll(".landing-chip")].filter(visible);
        chips.forEach((chip, i) => {
          const c = chip.getBoundingClientRect();
          const [w, h] = overlap(c, content);
          if (w > 0.5 && h > 0.5) out.callouts.push(`${describe(chip)} covers ${Math.round(w)}x${Math.round(h)} of the phone screen beyond its ${strip} px edge`);
          if (c.left < 0 || c.right > document.documentElement.clientWidth + 0.5) out.callouts.push(`${describe(chip)} leaves the viewport`);
          for (const other of chips.slice(i + 1)) {
            const [ow, oh] = overlap(c, other.getBoundingClientRect());
            if (ow > 0 && oh > 0) out.callouts.push(`${describe(chip)} overlaps ${describe(other)}`);
          }
        });
      }
      out.covered = [...new Set(out.covered)];
      out.tight = [...new Set(out.tight)];
      return out;
    }, { minGap, minTarget, strip });
  } finally {
    await style.evaluate(node => node.remove());
  }
}

/** The issues that fail a check (covered controls, tight reader controls, callouts on the mockup). */
export function failures(issues) {
  return [...issues.covered.map(m => "covered: " + m), ...issues.tight.map(m => "tight: " + m), ...issues.callouts.map(m => "callout: " + m)];
}

/** The reading button must keep its label, size and place between More and Quest,
 * including when the microphone changes it to Pause. Runs inside page.evaluate. */
export function readerActionsIssue() {
  const [left, middle, right] = [".sh-more-toggle", ".sh-reader-mic :is(.reader-go, .reader-pause)", ".sh-scroll"]
    .map(selector => document.querySelector(".sh-reader-actions " + selector));
  if (![left, middle, right].every(button => button?.textContent.trim())) return "missing action or label";
  const [a, b, c] = [left, middle, right].map(button => button.getBoundingClientRect());
  if ([a, b, c].some(r => r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight + 1))
    return "reading control too small or offscreen";
  if (a.right > b.left || b.right > c.left) return "reading controls overlap";
  return null;
}
