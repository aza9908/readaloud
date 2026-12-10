import { useEffect, useState, type ReactNode } from "react";

/**
 * On a phone the reader's controls sit under the page text and the picture, so a child had to
 * scroll to the bottom to switch the microphone on. This keeps the same main button in reach:
 * while the real one is off screen, a copy floats at the bottom edge; once the real button scrolls
 * into view, the copy steps away. It only listens to visibility changes, never to speech events.
 */
export function FloatingGo({ watch, onClick, disabled, label, children }: {
  watch: string; onClick: () => void; disabled?: boolean; label: string; children: ReactNode;
}) {
  const [offscreen, setOffscreen] = useState(false);

  useEffect(() => {
    const target = document.querySelector<HTMLElement>(".reader-paused > .reader-go");
    if (!target || typeof IntersectionObserver === "undefined") { setOffscreen(false); return; }
    const observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting), { threshold: 0.6 });
    observer.observe(target);
    return () => observer.disconnect();
  }, [watch]);

  if (!offscreen) return null;
  return (
    // A visual shortcut only: assistive tech and keyboards keep the one real button in the controls.
    <div className="reader-go-float" aria-hidden="true" data-label={label}>
      <button type="button" className="btn-primary reader-go" tabIndex={-1} onClick={onClick} disabled={disabled}>
        {children}
      </button>
    </div>
  );
}
