export const releaseParam = "__bookser";
export const releasePages = new Set(["/", "/profiles", "/home", "/library", "/heroes", "/progress"]);

export function releaseFromHtml(html: string) {
  return html.match(/<script\b[^>]*\bsrc=["']\/assets\/index-([\w-]+)\.js["']/i)?.[1];
}

export function releaseUrl(href: string, version?: string) {
  const url = new URL(href);
  if (version) url.searchParams.set(releaseParam, version);
  else url.searchParams.delete(releaseParam);
  return url.href;
}

// Never interrupt a story, a form, the microphone or a modal sheet.
export function safeUpdate(page: Document, path: string) {
  if (!releasePages.has(path) || page.hidden || !navigator.onLine) return false;
  if (page.querySelector('dialog[open],[role="dialog"],[aria-modal="true"],[data-speaking="true"],.reader-shell,.room-sheet,[aria-busy="true"],[contenteditable="true"]')) return false;
  if (page.activeElement?.matches('input,textarea,select')) return false;
  if (Array.from(page.querySelectorAll("input,textarea")).some(el =>
    el instanceof HTMLTextAreaElement ? el.value : el instanceof HTMLInputElement &&
    ["text", "search", "email", "password", "number", "tel"].includes(el.type) && !!el.value)) return false;
  // The decorative campfire runs forever, even when the family is idle.
  return !Array.from(page.querySelectorAll<HTMLMediaElement>("audio,video")).some(el =>
    !el.paused && !(el.muted && el.loop && el.matches('video.sh-scene-media[aria-hidden="true"]')));
}
