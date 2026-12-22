"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import {
  DECOR_STORAGE_KEY,
  THEME_STORAGE_KEY,
  resolveDecor,
  resolveTheme,
  themeById,
  type DecorLevel,
  type ThemeId,
} from "@/lib/themes";

interface AppThemeContext {
  /** The active artistic theme. "original" until the client has read the saved value. */
  theme: ThemeId;
  decor: DecorLevel;
  setTheme: (theme: ThemeId) => void;
  setDecor: (decor: DecorLevel) => void;
  /** The fixed mode of the active theme, or null for Original (follows Light/Dark). */
  fixedMode: "light" | "dark" | null;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
}

const Ctx = createContext<AppThemeContext | null>(null);

/** Applies a change with a short crossfade where the browser supports it. */
function withCrossfade(apply: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!reduce && typeof doc.startViewTransition === "function") {
    doc.startViewTransition(apply);
  } else {
    apply();
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage full: the choice still applies to this page.
  }
}

/**
 * The pre-paint script in the root layout has already set data-theme and
 * data-decor on <html>; this reads them once on the client and keeps
 * <html>, localStorage and React state in step afterwards.
 */
export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>("original");
  const [decor, setDecorState] = useState<DecorLevel>("full");
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const t = resolveTheme(root.getAttribute("data-theme"));
    const d = resolveDecor(root.getAttribute("data-decor"));
    root.setAttribute("data-theme", t);
    root.setAttribute("data-decor", d);
    setThemeState(t);
    setDecorState(d);

    // Another tab changed the theme: follow it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        const next = resolveTheme(e.newValue);
        root.setAttribute("data-theme", next);
        setThemeState(next);
      } else if (e.key === DECOR_STORAGE_KEY) {
        const next = resolveDecor(e.newValue);
        root.setAttribute("data-decor", next);
        setDecorState(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setTheme = useCallback((value: ThemeId) => {
    const next = resolveTheme(value);
    save(THEME_STORAGE_KEY, next);
    withCrossfade(() => {
      document.documentElement.setAttribute("data-theme", next);
      setThemeState(next);
    });
  }, []);

  const setDecor = useCallback((value: DecorLevel) => {
    const next = resolveDecor(value);
    save(DECOR_STORAGE_KEY, next);
    document.documentElement.setAttribute("data-decor", next);
    setDecorState(next);
  }, []);

  const value = useMemo<AppThemeContext>(
    () => ({
      theme,
      decor,
      setTheme,
      setDecor,
      fixedMode: themeById(theme)?.mode ?? null,
      pickerOpen,
      setPickerOpen,
    }),
    [theme, decor, setTheme, setDecor, pickerOpen],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppTheme(): AppThemeContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAppTheme must be used inside AppThemeProvider");
  return ctx;
}
