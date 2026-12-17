/**
 * nativeChrome.ts — the iPhone app's status bar follows the page, not the device appearance.
 *
 * index.html carries two `theme-color` metas keyed on prefers-color-scheme. Inside the app the page
 * chooses its own theme (child screens of the campfire shell are dark whatever the device says), so
 * the app keeps a single meta in step with the page: the body's colour, else the `dark` class.
 * WKWebView publishes it as `themeColor` and BookserViewController (ios/App/App/AppDelegate.swift)
 * picks light or dark status-bar text from it. Nothing happens in a browser.
 */
import { isNativeApp } from "./platform";

const DARK = "#0d0a08";
const LIGHT = "#fff5e3";

export function pageColor(root: Element, bodyColor: string): string {
  const visible = bodyColor && !/^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/.test(bodyColor.trim());
  if (visible) return bodyColor;
  return root.classList.contains("dark") ? DARK : LIGHT;
}

export function installNativeChrome(doc: Document = document) {
  if (!isNativeApp) return;
  doc.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.remove());
  const meta = doc.createElement("meta");
  meta.name = "theme-color";
  doc.head.appendChild(meta);
  const root = doc.documentElement;
  const sync = () => {
    const color = pageColor(root, doc.body ? getComputedStyle(doc.body).backgroundColor : "");
    if (meta.content !== color) meta.content = color;
  };
  sync();
  // The theme lives on <html> (class "dark", data-child, data-shell); a route change can repaint the body.
  new MutationObserver(() => requestAnimationFrame(sync)).observe(root, { attributes: true, attributeFilter: ["class", "data-child", "data-shell", "data-theme"] });
  window.addEventListener("popstate", () => requestAnimationFrame(sync));
}
