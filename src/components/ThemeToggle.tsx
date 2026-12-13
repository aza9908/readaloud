import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { READER_COPY } from "@/lib/readerCopy";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const isDark = () => document.documentElement.classList.contains("dark");
function watchTheme(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function useDarkAppearance() {
  return useSyncExternalStore(watchTheme, isDark, () => false);
}

/** Switch the whole app to the dark (evening) or light (day) theme and remember it on this device. */
export function setDarkAppearance(next: boolean) {
  document.documentElement.classList.toggle("dark", next);
  try { localStorage.setItem("theme", next ? "dark" : "light"); } catch { /* Use this tab's theme. */ }
}

export function ThemeToggle({ labels }: { labels?: { light: string; dark: string } } = {}) {
  const dark = useDarkAppearance();
  const theme = READER_COPY[useGuidePreferences().language].theme;
  const label = dark ? (labels ?? theme).light : (labels ?? theme).dark;
  return (
    <button type="button" className="theme-switch" aria-label={label} title={label}
      onClick={() => setDarkAppearance(!isDark())}>
      {dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  );
}
