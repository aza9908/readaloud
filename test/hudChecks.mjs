// HUD precision checks (owner, 2026-12-18: «всё съехало», «не видно монет сколько», «знаки закрывают текст сказки»):
// measured on the live layout. Used by test/hudPrecision.browser.mjs.
//
// - composite: the level badge's pieces keep their designed places in its one coordinate system (1 unit = 1 px of
//              the owner's screenshot 06, emblem 270 units wide): ribbon at (194, 60) units from the emblem, plate at
//              (174, 188), heights 124 / 90, the plate's right end 68 units past the ribbon's; tolerance 1 px.
// - fit:       no HUD text is wider than its box; the rank ends before the ribbon's arrow, the XP number between the
//              hex and the plate's arrow; the coin count is whole, inside the screen.
// - inside:    every HUD control and label is inside the screen's safe area and no two HUD parts overlap.
// - text:      the reading text never lies under a control, no word runs past its column or the screen, and the
//              column does not scroll sideways.
// - contrast:  HUD labels (and the reading text) against the pixels under them: ≥ 4.5 : 1 for 90 % of the box.

const U = 270; // emblem width in units
export const DESIGN = { rankX: 194, rankY: 60, rankH: 124, plateX: 174, plateY: 188, plateH: 90, plateOver: 68, rankPadR: 100, platePadL: 88, platePadR: 67 };

/** @param {import("playwright-core").Page} page */
export async function hudIssues(page) {
  return page.evaluate(({ U, D }) => {
    const out = { composite: [], fit: [], inside: [] };
    const R = el => el.getBoundingClientRect();
    for (const level of document.querySelectorAll(".sh-level")) {
      const e = R(level.querySelector(".sh-lv-emblem")), rk = R(level.querySelector(".sh-lv-rank")), xp = R(level.querySelector(".sh-lv-xp"));
      const u = e.width / U;
      const near = (got, want, what) => { if (Math.abs(got - want) > 1) out.composite.push(`${what}: ${got.toFixed(1)} px, designed ${want.toFixed(1)} px (u ${u.toFixed(3)})`); };
      near(rk.left - e.left, D.rankX * u, "ribbon left"); near(rk.top - e.top, D.rankY * u, "ribbon top"); near(rk.height, D.rankH * u, "ribbon height");
      near(xp.left - e.left, D.plateX * u, "plate left"); near(xp.top - e.top, D.plateY * u, "plate top"); near(xp.height, D.plateH * u, "plate height");
      near(xp.right - rk.right, D.plateOver * u, "plate end past the ribbon");
      const rt = R(level.querySelector(".sh-lv-rank .sh-lv-text")), xt = R(level.querySelector(".sh-lv-xp .sh-lv-text"));
      if (rt.right > rk.right - D.rankPadR * u + 1) out.fit.push(`rank text ends at ${Math.round(rt.right)}, the ribbon's arrow starts at ${Math.round(rk.right - D.rankPadR * u)}`);
      if (xt.left < xp.left + D.platePadL * u - 1 || xt.right > xp.right - D.platePadR * u + 1) out.fit.push(`XP text ${Math.round(xt.left)}–${Math.round(xt.right)} outside ${Math.round(xp.left + D.platePadL * u)}–${Math.round(xp.right - D.platePadR * u)}`);
      if (rt.top < rk.top || rt.bottom > rk.bottom || xt.top < xp.top || xt.bottom > xp.bottom) out.fit.push("badge text taller than its plate");
    }
    for (const el of document.querySelectorAll(".sh-level .sh-lv-text, .sh-lv-num, .sh-coin-count, .sh-stat small, .sh-stat b, .sh-scroll-label, .sh-mic-hint, .sh-more-toggle, .sh-market-button")) {
      if (!el.getClientRects().length || el.getBoundingClientRect().width <= 2) continue; // not drawn, or a screen-reader-only label
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline") out.fit.push(`${el.className} «${el.textContent.trim()}» cut: ${el.scrollWidth} > ${el.clientWidth}`);
    }
    const vw = innerWidth, vh = innerHeight;
    const hud = [...document.querySelectorAll(".sh-hud .sh-back, .sh-hud .sh-level, .sh-hud .sh-stats, .sh-hud .sh-coin-medallion, .sh-hud .sh-coin-count, .sh-hud .sh-market-button, .sh-hud .sh-round")].filter(el => el.getClientRects().length);
    for (const el of hud) {
      const r = R(el);
      if (r.left < -.5 || r.top < -.5 || r.right > vw + .5 || r.bottom > vh + .5) out.inside.push(`${el.className} off screen: ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} of ${vw}×${vh}`);
    }
    const parts = hud.filter(el => !el.classList.contains("sh-coin-count"));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = R(parts[i]), b = R(parts[j]);
      if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 1 && y > 1) out.inside.push(`${parts[i].className} overlaps ${parts[j].className} (${Math.round(x)}×${Math.round(y)})`);
    }
    return out;
  }, { U, D: DESIGN });
}

/** The reading text (`words`) against the controls: nothing over it, nothing past its column or the screen. */
export async function textIssues(page, { words = ".sh-reader-page .karaoke-word", column = ".sh-reader-page", controls = ".sh-reader-hud :is(.sh-back, .sh-level, .sh-stats, .sh-coin-medallion, .sh-market-button, .sh-round), .sh-reader-dock .sh-reader-guide, .sh-reader-dock .sh-reader-actions > *, .sh-reader-dock .sh-reader-status > *, .sh-edge, .sh-more-menu:not([hidden])" } = {}) {
  return page.evaluate(({ words, column, controls }) => {
    const out = [];
    const col = document.querySelector(column);
    if (!col) return out;
    const cr = col.getBoundingClientRect();
    if (col.scrollWidth > col.clientWidth + 1) out.push(`text column scrolls sideways: ${col.scrollWidth} > ${col.clientWidth}`);
    const ctl = [...document.querySelectorAll(controls)].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden").map(el => [el, el.getBoundingClientRect()]).filter(([, r]) => r.width > 2 && r.height > 2);
    const seen = new Set();
    // A long page scrolls under a bottom dock (that is how it reads on); the checks below run at the top of the
    // scroll (controls in the upper half must not cover a word) and at its end (nothing may cover a word: the
    // last lines must come clear of the dock).
    const scroller = col.scrollHeight > col.clientHeight + 1 && getComputedStyle(col).overflowY !== "visible" ? col : document.scrollingElement;
    const keep = scroller.scrollTop;
    const pass = endPass => {
      const cr2 = col.getBoundingClientRect();
      for (const w of document.querySelectorAll(words)) {
        for (const r0 of w.getClientRects()) {
          if (r0.width < 1) continue;
          // What shows of the word: its box cut by the column's own scroll box.
          const r = { left: r0.left, right: r0.right, top: Math.max(r0.top, cr2.top), bottom: Math.min(r0.bottom, cr2.bottom) };
          if (r.bottom < Math.max(0, cr2.top) + 1 || r.top > Math.min(innerHeight, cr2.bottom) - 1) continue;
          if (r.bottom < 0 || r.top > innerHeight) continue;
          if (!endPass && (r.right > cr2.right + 1 || r.right > innerWidth || r.left < 0)) out.push(`«${w.textContent}» runs past the column (${Math.round(r.left)}–${Math.round(r.right)}, column to ${Math.round(cr2.right)}, screen ${innerWidth})`);
          for (const [el, b0] of ctl) {
            const b = el.getBoundingClientRect();
            if (!endPass && (b.top + b.bottom) / 2 > innerHeight / 2) continue;
            const x = Math.min(r.right, b.right) - Math.max(r.left, b.left), y = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
            const key = el.className + "|" + w.textContent;
            if (x > 1 && y > 1 && !seen.has(key)) { seen.add(key); out.push(`«${w.textContent}» under ${typeof el.className === "string" ? el.className : el.tagName}${endPass ? " (end of the page)" : ""}`); }
          }
        }
        if (out.length > 12) break;
      }
    };
    pass(false);
    // The first screen shows the tale: at least two of its lines (or the whole page if it is one line); a phone on its
    // side (≤ 500 px tall) at the largest type has room for one, and the column follows the cursor there.
    // Line bands: a word broken over two lines inside one box (a very long word at the largest type) is two lines.
    const frags = [...document.querySelectorAll(words)].flatMap(w => [...w.getClientRects()]).filter(r => r.width && r.height);
    const first = document.querySelector(words);
    const lh = first ? parseFloat(getComputedStyle(first.parentElement).lineHeight) : NaN;
    const lineH = Math.min(Number.isFinite(lh) ? lh : Infinity, ...frags.map(r => r.height));
    const lineTops = new Set(), allTops = new Set();
    for (const r of frags) {
      const n = Math.max(1, Math.round(r.height / lineH));
      for (let k = 0; k < n; k++) {
        const top = r.top + k * lineH, bottom = top + lineH, key = Math.round(top / 4);
        allTops.add(key);
        if (top >= Math.max(0, cr.top) - 1 && bottom <= Math.min(innerHeight, cr.bottom) + 1) lineTops.add(key);
      }
    }
    if (lineTops.size < Math.min(innerHeight <= 500 ? 1 : 2, allTops.size)) out.push(`only ${lineTops.size} line(s) of the text on the first screen`);
    scroller.scrollTop = scroller.scrollHeight;
    pass(true);
    scroller.scrollTop = keep;
    return out;
  }, { words, column, controls });
}

/**
 * Contrast of text against the pixels under it: the text is hidden, its box is captured and every pixel's contrast
 * with the text colour is computed; 90 % of the box must reach `min`. `selectors` are text elements.
 * @param {import("playwright-core").Page} page
 */
export async function contrastIssues(page, selectors, { min = 4.5, limit = 40, clip = null, covers = null } = {}) {
  const boxes = await page.evaluate(({ selectors, limit, clip, covers }) => {
    const list = [];
    // Text cut off by its scroll box, or lying under a control, is not measured here (textIssues reports it).
    const box = clip && document.querySelector(clip)?.getBoundingClientRect();
    const over = covers ? [...document.querySelectorAll(covers)].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect()) : [];
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    for (const el of document.querySelectorAll(selectors)) {
      const er = el.getBoundingClientRect();
      if (box && el.closest(clip) && (er.top < box.top - 1 || er.bottom > box.bottom + 1)) continue;
      if (el.closest(clip || "#none") && over.some(o => hit(o, er))) continue;
      if (!el.getClientRects().length || !el.textContent.trim()) continue;
      const s = getComputedStyle(el); if (s.visibility === "hidden" || +s.opacity === 0) continue;
      // Visually hidden text (1 px clip box, kept for screen readers) is not on screen.
      if (er.width <= 2 && er.height <= 2) continue;
      // Not drawn (an ancestor at opacity 0, e.g. the reader's pinned coin copy while it waits): nothing to read.
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      // The text's own box (a range over it), not the element's: a button's frame and screws are not under its text.
      const range = document.createRange(); range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        // Cut to the element's own box: text past an ellipsis is not drawn.
        const x = Math.max(0, r.left, er.left), y = Math.max(0, r.top, er.top), w = Math.min(innerWidth, r.right, er.right) - x, h = Math.min(innerHeight, r.bottom, er.bottom) - y;
        if (w < 4 || h < 4) continue;
        el.dataset.contrastId = String(list.length);
        // Outlined text (an 8-way text-shadow ring, declared as --text-ring on the element itself) is read against its own outline.
        const ring = s.getPropertyValue("--text-ring").trim(), parentRing = el.parentElement ? getComputedStyle(el.parentElement).getPropertyValue("--text-ring").trim() : "";
        const outline = ring && ring !== parentRing ? ring : "";
        list.push({ id: list.length, x, y, w, h, color: s.color, outline, text: el.textContent.trim().slice(0, 24) });
        break;
      }
      if (list.length >= limit) break;
    }
    return list;
  }, { selectors, limit, clip, covers });
  if (!boxes.length) return [];
  await page.addStyleTag({ content: "[data-contrast-id], [data-contrast-id] * { color: transparent !important; text-shadow: none !important; -webkit-text-stroke: 0 !important; } [data-contrast-id] img { visibility: hidden !important; }" }).then(h => h.evaluate(el => el.setAttribute("data-contrast-style", "")));
  const shot = (await page.screenshot({ animations: "disabled", scale: "css" })).toString("base64");
  await page.evaluate(() => { document.querySelector("[data-contrast-style]")?.remove(); document.querySelectorAll("[data-contrast-id]").forEach(el => delete el.dataset.contrastId); });
  return page.evaluate(async ({ shot, boxes, min }) => {
    const img = new Image(); img.src = "data:image/png;base64," + shot; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const k = img.width / innerWidth;
    const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
    const lum = (r, gg, b) => .2126 * lin(r) + .7152 * lin(gg) + .0722 * lin(b);
    const parse = v => { const p = document.createElement("canvas").getContext("2d"); p.fillStyle = v; p.fillRect(0, 0, 1, 1); return [...p.getImageData(0, 0, 1, 1).data]; };
    const out = [];
    for (const b of boxes) {
      const [tr, tg, tb] = parse(b.color); const lt = lum(tr, tg, tb);
      if (b.outline) { const [or, og, ob] = parse(b.outline); const lo = lum(or, og, ob); const r = (Math.max(lt, lo) + .05) / (Math.min(lt, lo) + .05);
        if (r < min) out.push(`«${b.text}» outline ${r.toFixed(2)}:1`); continue; }
      const d = g.getImageData(Math.round(b.x * k), Math.round(b.y * k), Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(b.h * k))).data;
      const ratios = [];
      let same = 0, all = 0;
      for (let i = 0; i < d.length; i += 4) {
        all++;
        // Pixels in the text's own colour are its decoration (the current word's underline), not its background.
        if (Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) < 24) { same++; continue; }
        const lb = lum(d[i], d[i + 1], d[i + 2]); ratios.push((Math.max(lt, lb) + .05) / (Math.min(lt, lb) + .05));
      }
      if (same > all / 2) { out.push(`«${b.text}» lies on its own colour`); continue; }
      ratios.sort((a, z) => a - z);
      const p10 = ratios[Math.floor(ratios.length * .1)];
      if (p10 < min) out.push(`«${b.text}» ${p10.toFixed(2)}:1 (text ${b.color})`);
    }
    return out;
  }, { shot, boxes, min });
}

/**
 * Covered text anywhere on the screen: for every visible text run (an element with its own text), the topmost
 * element at a few points of the run must be that element, one of its ancestors' descendants that holds the text,
 * or something transparent to the eye (pointer-events: none overlays are checked too, by elementsFromPoint order).
 * Reports text that another element is drawn over, and text cut by the screen's edge.
 * @param {import("playwright-core").Page} page
 */
export async function coveredText(page, { scope = "body", ignore = "" } = {}) {
  return page.evaluate(({ scope, ignore }) => {
    const out = [];
    const root = document.querySelector(scope) || document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    const decorative = el => { const s = getComputedStyle(el); return +s.opacity < .05 || s.visibility === "hidden"; };
    for (let node = walker.nextNode(); node && out.length < 15; node = walker.nextNode()) {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      const el = node.parentElement;
      if (!text || !el || seen.has(el) || (ignore && el.closest(ignore))) continue;
      if (el.closest('[aria-hidden="true"] .sr-only, .sr-only, [hidden], script, style, noscript, dialog:not([open])')) continue;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      seen.add(el);
      const range = document.createRange(); range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (r.width < 4 || r.height < 6) continue;
        const vis = { left: Math.max(r.left, 0), right: Math.min(r.right, innerWidth), top: Math.max(r.top, 0), bottom: Math.min(r.bottom, innerHeight) };
        // Boxes that clip their content (a scrolling column, a one-line caption with an ellipsis): only what they show.
        let clipped = false;
        for (let a = el; a && a !== document.body; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflowX === "visible" && s.overflowY === "visible") continue;
          const b = a.getBoundingClientRect();
          if (s.overflowX !== "visible") { if (r.right > b.right + 1 || r.left < b.left - 1) clipped = true; vis.left = Math.max(vis.left, b.left); vis.right = Math.min(vis.right, b.right); }
          if (s.overflowY !== "visible") { vis.top = Math.max(vis.top, b.top); vis.bottom = Math.min(vis.bottom, b.bottom); }
        }
        if (vis.right - vis.left < 4 || vis.bottom - vis.top < 6) continue;
        // A row that scrolls sideways (chips, carousels) shows the rest on a swipe.
        let scroller = el.parentElement;
        while (scroller && scroller !== document.body) { const o = getComputedStyle(scroller).overflowX; if ((o === "auto" || o === "scroll") && scroller.scrollWidth > scroller.clientWidth + 1) break; scroller = scroller.parentElement; }
        const inScroller = scroller && scroller !== document.body;
        if (!inScroller && !clipped && (r.left < -1 || r.right > innerWidth + 1)) { out.push(`«${text.slice(0, 30)}» runs off the screen (${Math.round(r.left)}–${Math.round(r.right)})`); break; }
        const y = (vis.top + vis.bottom) / 2;
        for (const x of [vis.left + 2, (vis.left + vis.right) / 2, vis.right - 2]) {
          const stack = document.elementsFromPoint(x, y);
          const top = stack.find(e => !decorative(e) && getComputedStyle(e).pointerEvents !== "none" || e === el || el.contains(e) || e.contains(el));
          if (!top || top === el || el.contains(top) || top.contains(el)) continue;
          // A sibling inside the same control (an icon in the button) is not a cover.
          if (top.closest("button, a, [role=button]") && top.closest("button, a, [role=button]") === el.closest("button, a, [role=button]")) continue;
          // A bar pinned to the bottom (fixed / sticky) over text the page can still scroll up from under it.
          let pin = top; while (pin && pin !== document.body && !/fixed|sticky/.test(getComputedStyle(pin).position)) pin = pin.parentElement;
          const room = document.scrollingElement.scrollHeight - innerHeight - scrollY;
          if (pin && pin !== document.body && pin.getBoundingClientRect().top > innerHeight / 2 && room >= vis.bottom - pin.getBoundingClientRect().top) continue;
          const cls = typeof top.className === "string" ? top.className.split(/\s+/).slice(0, 2).join(".") : top.tagName;
          out.push(`«${text.slice(0, 30)}» under ${top.tagName.toLowerCase()}.${cls}`);
          break;
        }
        break;
      }
    }
    return out;
  }, { scope, ignore });
}
