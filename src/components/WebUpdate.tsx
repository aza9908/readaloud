import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { isNativeApp } from "@/lib/platform";
import { useGuidePreferences } from "./GuidePreferences";

// A tab restored from iOS's page cache can keep running an old module for days.
// Never interrupt a recording, a quiz or a partially completed form.
export function WebUpdate() {
  const { language } = useGuidePreferences();
  const [path] = useLocation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || isNativeApp) return;
    const current = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src;
    if (!current) return;
    let last = 0;
    const abort = new AbortController();
    const check = async () => {
      if (document.hidden || !navigator.onLine || Date.now() - last < 30000) return;
      last = Date.now();
      try {
        const response = await fetch("/index.html?version=" + last, { cache: "no-store", signal: abort.signal });
        if (!response.ok || response.redirected) return;
        const src = (await response.text()).match(/<script\b[^>]*\bsrc=["'](\/assets\/index-[\w-]+\.js)["']/i)?.[1];
        if (src && !abort.signal.aborted) setReady(new URL(src, location.origin).href !== current);
      } catch { /* Keep the last working page offline. */ }
    };
    const events = ["pageshow", "online", "focus"];
    for (const event of events) window.addEventListener(event, check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 300000);
    void check();
    return () => {
      abort.abort();
      for (const event of events) window.removeEventListener(event, check);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);
  if (!ready || !["/library", "/home", "/profiles", "/"].includes(path)) return null;
  return <button type="button" className="web-update" onClick={() => location.reload()}>
    {{ ru: "Обновить Bookser", kk: "Bookser қолданбасын жаңарту", en: "Update Bookser" }[language]}
  </button>;
}
