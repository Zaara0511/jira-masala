"use client";

import { useEffect, useState } from "react";

import { ThemeArt } from "./theme-art";
import { useAppTheme } from "./theme-context";

const EVENT = "jm:story-done";

/** Signals that a story was just moved to Done. Purely visual; safe to call anywhere. */
export function celebrateStoryDone() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

/**
 * A tiny themed moment (under 700 ms) when a story is completed. Shown only in
 * artistic themes with decorations on, and never with reduced motion.
 */
export function ThemeCelebration() {
  const { theme, decor } = useAppTheme();
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    const on = () => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      setBurst((n) => n + 1);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  useEffect(() => {
    if (!burst) return;
    const t = window.setTimeout(() => setBurst(0), 700);
    return () => window.clearTimeout(t);
  }, [burst]);

  if (!burst || theme === "original" || decor === "off") return null;
  return (
    <div key={burst} aria-hidden className="jm-celebrate pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2">
      <ThemeArt slot="celebrate" />
    </div>
  );
}
