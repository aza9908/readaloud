// Design checks (owner review 2026-12-17, «кнопки криво стоят», «ту кнопку сложно найти»): what a designer
// looks at first, measured on the live layout. Used by test/designQa.browser.mjs and scripts/design-qa-screens.mjs.
//
// - rows:     buttons side by side in one row (same parent, overlapping vertically) differ in top or height by more than 1 px.
// - columns:  full-width buttons stacked in one column (same parent) differ in left edge or width by more than 1 px.
// - spacing:  a flex/grid gap or a padding inside `root` that is not on the 4-px scale (0, 1, 2, then multiples of 4).
// - primary:  the screen's primary action (`[data-primary]`, else the first `.world-primary` / `.sh-gold`) is not
//             on the first screen (its top at least 48 px above the fold), or there is more than one `[data-primary]`.
// - colours:  a visible element on a campfire child screen whose text, background or border is purple or teal
//             (hue 160–300°, saturation over 25 %, not a picture). The campfire palette is browns, golds and cream.
// - overflow: horizontal page scroll, or a control's text cut by its box.
//
// `root` limits rows/columns/spacing to one part of the page (a CSS selector); the rest runs on the whole page.

/** @param {import("playwright-core").Page} page */
export async function designIssues(page, { root = "body", scale = 4, campfire } = {}) {
  return page.evaluate(({ root, scale, campfire }) => {
    const out = { rows: [], columns: [], spacing: [], primary: [], colours: [], overflow: [] };
    const scope = document.querySelector(root) || document.body;
    const visible = el => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      return !el.closest('[hidden], [aria-hidden="true"], .sr-only, details:not([open]) > :not(summary)');
    };
    const name = el => {
      const t = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 32);
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${t ? ` «${t}»` : ""}`;
    };
    const controls = [...scope.querySelectorAll("button, a[href], [role=button], [role=tab]")].filter(visible);
    const byParent = new Map();
    for (const el of controls) { const p = el.parentElement; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push(el); }
    for (const [parent, kids] of byParent) {
      if (kids.length < 2) continue;
      const ps = getComputedStyle(parent);
      const rects = kids.map(el => [el, el.getBoundingClientRect()]);
      // Row: siblings overlapping vertically in a flex/grid row.
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const [a, ra] = rects[i], [b, rb] = rects[j];
        const sameRow = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > Math.min(ra.height, rb.height) / 2;
        if (sameRow && /flex|grid/.test(ps.display) && (Math.abs(ra.top - rb.top) > 1 || Math.abs(ra.height - rb.height) > 1))
          out.rows.push(`${name(a)} / ${name(b)}: top ${Math.round(ra.top)}/${Math.round(rb.top)}, height ${Math.round(ra.height)}/${Math.round(rb.height)}`);
      }
      // Column: full-width buttons (at least 60 % of the parent) stacked one under another.
      const pr = parent.getBoundingClientRect();
      const wide = rects.filter(([el, r]) => el.tagName === "BUTTON" && r.width >= pr.width * .6 && r.height >= 40);
      for (let i = 1; i < wide.length; i++) {
        const [a, ra] = wide[i - 1], [b, rb] = wide[i];
        if (rb.top >= ra.bottom - 1 && (Math.abs(ra.left - rb.left) > 1 || Math.abs(ra.width - rb.width) > 1))
          out.columns.push(`${name(a)} / ${name(b)}: left ${Math.round(ra.left)}/${Math.round(rb.left)}, width ${Math.round(ra.width)}/${Math.round(rb.width)}`);
      }
    }
    const onScale = v => v <= 2 || Math.abs(v / scale - Math.round(v / scale)) < .05;
    for (const el of [scope, ...scope.querySelectorAll("*")]) {
      if (!visible(el) || el.closest("svg")) continue;
      const s = getComputedStyle(el);
      const values = [];
      if (/flex|grid/.test(s.display)) values.push(["row-gap", s.rowGap], ["column-gap", s.columnGap]);
      values.push(["padding-top", s.paddingTop], ["padding-left", s.paddingLeft]);
      for (const [prop, raw] of values) {
        const v = parseFloat(raw);
        if (Number.isFinite(v) && !onScale(v)) { out.spacing.push(`${name(el)} ${prop} ${Math.round(v * 10) / 10}px`); break; }
      }
    }
    const marked = [...document.querySelectorAll("[data-primary]")].filter(visible);
    if (marked.length > 1) out.primary.push(`${marked.length} primary actions: ${marked.map(name).join(", ")}`);
    const primary = marked[0] || [...document.querySelectorAll(".world-primary, .sh-gold, .btn-primary")].find(visible);
    if (primary) {
      const r = primary.getBoundingClientRect();
      // It must start on the first screen with at least 48 px of it showing (a card may run below the fold).
      if (r.top < 0 || r.top > innerHeight - Math.min(48, r.height) || r.left < 0 || r.right > innerWidth + 1) out.primary.push(`${name(primary)} at ${Math.round(r.top)}–${Math.round(r.bottom)} of ${innerHeight}`);
    }
    const isCampfire = campfire ?? (document.documentElement.dataset.shell === "shyrak" && document.documentElement.dataset.child !== undefined);
    if (isCampfire) {
      const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      const rgba = value => { g.clearRect(0, 0, 1, 1); g.fillStyle = "#000"; g.fillStyle = value; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
      const hsl = ([r, gr, b]) => { r /= 255; gr /= 255; b /= 255; const max = Math.max(r, gr, b), min = Math.min(r, gr, b), l = (max + min) / 2, d = max - min;
        if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); const h = max === r ? ((gr - b) / d) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4; return [(h * 60 + 360) % 360, s, l]; };
      const cool = value => { if (!value || value === "transparent" || value.startsWith("rgba(0, 0, 0, 0)")) return false; const c = rgba(value); if (c[3] < .2) return false;
        const [h, s, l] = hsl(c); return h >= 160 && h <= 300 && s > .25 && l > .08 && l < .92; };
      const seen = new Set();
      for (const el of document.body.querySelectorAll("*")) {
        if (!visible(el) || /^(IMG|PICTURE|VIDEO|CANVAS|svg|path|circle|SOURCE)$/i.test(el.tagName) || el.closest("svg, picture, .book-jacket, [data-art], .sh-card-art")) continue;
        const s = getComputedStyle(el);
        const bad = [["color", s.color], ["background", s.backgroundColor], ["border", parseFloat(s.borderTopWidth) ? s.borderTopColor : ""]].find(([, v]) => cool(v));
        if (bad && !seen.has(name(el))) { seen.add(name(el)); out.colours.push(`${name(el)} ${bad[0]} ${bad[1]}`); }
        if (out.colours.length > 20) break;
      }
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) out.overflow.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${innerWidth}`);
    for (const el of controls) if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== "visible") out.overflow.push(`${name(el)} text cut (${el.scrollWidth} > ${el.clientWidth})`);
    return out;
  }, { root, scale, campfire });
}

/** The checks a screen must pass in CI; spacing is reported, the rest fails. */
export const designFailures = (issues, keys = ["rows", "columns", "primary", "colours", "overflow"]) =>
  keys.flatMap(key => (issues[key] || []).map(item => `${key}: ${item}`));
