"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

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
  /**
   * The theme on screen: a preview if one is showing, otherwise the saved
   * theme. "original" until the client has read the saved value.
   */
  theme: ThemeId;
  /** The theme saved in this browser (never a preview). */
  savedTheme: ThemeId;
  /** The theme being previewed, or null. */
  preview: ThemeId | null;
  /**
   * Shows a theme on this page without saving it (the homepage demo).
   * Cleared by clearPreview, setTheme, browser Back/Forward, a page restored
   * from the back/forward cache, and a theme change in another tab.
   */
  previewTheme: (theme: ThemeId) => void;
  /** Ends a preview and shows the saved theme again. Safe to call anytime. */
  clearPreview: () => void;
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

/** The theme saved in this browser, read fresh (another tab may have changed it). */
export function readSavedTheme(storage: Pick<Storage, "getItem"> | null | undefined): ThemeId {
  try {
    return resolveTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return resolveTheme(null);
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
  const [preview, setPreview] = useState<ThemeId | null>(null);
  const previewRef = useRef<ThemeId | null>(null);
  previewRef.current = preview;
  const [decor, setDecorState] = useState<DecorLevel>("full");
  const [pickerOpen, setPickerOpen] = useState(false);

  const clearPreview = useCallback(() => {
    if (previewRef.current === null) return;
    previewRef.current = null;
    const saved = readSavedTheme(window.localStorage);
    document.documentElement.setAttribute("data-theme", saved);
    setThemeState(saved);
    setPreview(null);
  }, []);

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
        // A change in another tab also ends any preview on this page.
        const next = resolveTheme(e.newValue);
        previewRef.current = null;
        setPreview(null);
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

  // Browser Back/Forward, or a page restored from the back/forward cache,
  // shows the saved theme again: a preview never outlives the page view.
  useEffect(() => {
    const onPopState = () => clearPreview();
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) clearPreview();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [clearPreview]);

  const previewTheme = useCallback((value: ThemeId) => {
    const next = resolveTheme(value);
    previewRef.current = next;
    withCrossfade(() => {
      document.documentElement.setAttribute("data-theme", next);
      setPreview(next);
    });
  }, []);

  const setTheme = useCallback((value: ThemeId) => {
    const next = resolveTheme(value);
    save(THEME_STORAGE_KEY, next);
    previewRef.current = null;
    withCrossfade(() => {
      document.documentElement.setAttribute("data-theme", next);
      setThemeState(next);
      setPreview(null);
    });
  }, []);

  const setDecor = useCallback((value: DecorLevel) => {
    const next = resolveDecor(value);
    save(DECOR_STORAGE_KEY, next);
    document.documentElement.setAttribute("data-decor", next);
    setDecorState(next);
  }, []);

  const value = useMemo<AppThemeContext>(
    () => {
      const shown = preview ?? theme;
      return {
        theme: shown,
        savedTheme: theme,
        preview,
        previewTheme,
        clearPreview,
        decor,
        setTheme,
        setDecor,
        fixedMode: themeById(shown)?.mode ?? null,
        pickerOpen,
        setPickerOpen,
      };
    },
    [theme, preview, previewTheme, clearPreview, decor, setTheme, setDecor, pickerOpen],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppTheme(): AppThemeContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAppTheme must be used inside AppThemeProvider");
  return ctx;
}
