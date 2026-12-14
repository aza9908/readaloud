import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { isNativeApp } from "@/lib/platform";
import { releaseFromHtml, releasePages, releaseParam, releaseUrl, safeUpdate } from "@/lib/webRelease";
import { useGuidePreferences } from "./GuidePreferences";

function refresh(version: string, manual = false) {
  const key = "bookser.refresh";
  try {
    if (!manual && sessionStorage.getItem(key) === version) return;
    sessionStorage.setItem(key, version);
  } catch {
    // Without session storage rely on an explicit tap, never a reload loop.
    if (!manual) return;
  }
  location.replace(releaseUrl(location.href, version));
}

export function WebUpdate() {
  const { language } = useGuidePreferences();
  const [path] = useLocation();
  const [ready, setReady] = useState("");
  useEffect(() => {
    if (!import.meta.env.PROD || isNativeApp) return;
    const current = releaseFromHtml(document.querySelector('script[type="module"][src*="/assets/index-"]')?.outerHTML ?? "");
    if (!current) return;
    if (new URL(location.href).searchParams.has(releaseParam)) {
      history.replaceState(history.state, "", releaseUrl(location.href));
    }
    let last = 0;
    let checking = false;
    const abort = new AbortController();
    const check = async (event?: Event) => {
      const urgent = event?.type === "vite:preloadError";
      if (document.hidden || !navigator.onLine || checking || (!urgent && Date.now() - last < 10000)) return;
      last = Date.now();
      checking = true;
      const request = new AbortController();
      const cancel = () => request.abort();
      abort.signal.addEventListener("abort", cancel);
      const timeout = window.setTimeout(cancel, 12000);
      try {
        const response = await fetch("/index.html?version=" + last, { cache: "no-store", signal: request.signal });
        if (!response.ok || response.redirected) return;
        const version = releaseFromHtml(await response.text());
        if (version && !request.signal.aborted) setReady(version === current ? "" : version);
      } catch { /* Keep the last working page offline. */ }
      finally {
        clearTimeout(timeout);
        abort.signal.removeEventListener("abort", cancel);
        checking = false;
      }
    };
    const events = ["pageshow", "online", "focus", "vite:preloadError"];
    for (const event of events) window.addEventListener(event, check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 60000);
    void check();
    return () => {
      abort.abort();
      for (const event of events) window.removeEventListener(event, check);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!ready || !releasePages.has(path)) return;
    let lastInput = Date.now();
    const postpone = () => { lastInput = Date.now(); };
    const events = ["keydown", "pointerdown", "input", "scroll", "pageshow", "visibilitychange"];
    for (const event of events) window.addEventListener(event, postpone, true);
    const id = window.setInterval(() => {
      if (Date.now() - lastInput > 4500 && location.pathname === path && safeUpdate(document, path)) refresh(ready);
    }, 1000);
    return () => {
      clearInterval(id);
      for (const event of events) window.removeEventListener(event, postpone, true);
    };
  }, [ready, path]);
  if (!ready || !releasePages.has(path)) return null;
  return <button type="button" className="web-update" onClick={() => refresh(ready, true)}>
    {{ ru: "Обновить Bookser", kk: "Bookser қолданбасын жаңарту", en: "Update Bookser" }[language]}
  </button>;
}
