/**
 * Optional artistic themes. "original" is the app's own look (with its
 * Light/Dark/System choice); every other theme has one fixed mode.
 *
 * The visual rules live in src/styles/themes/<id>.css. This file holds what
 * the picker shows and what the pre-paint script accepts.
 * See docs/themes-plan.md.
 */

export const THEME_IDS = ["original", "sweet-shop", "garden-journal", "scrapbook-archive", "creative-studio"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DECOR_LEVELS = ["full", "minimal", "off"] as const;
export type DecorLevel = (typeof DECOR_LEVELS)[number];

export const THEME_STORAGE_KEY = "jm-theme";
export const DECOR_STORAGE_KEY = "jm-decor";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  /** Fixed colour scheme; null follows the Light/Dark/System choice (Original only). */
  mode: "light" | "dark" | null;
  /** Five swatches for the picker: background, surface, sidebar, primary, accent. */
  swatches: [string, string, string, string, string];
  /** Built and reviewed. Themes still in progress are listed but cannot be chosen. */
  ready: boolean;
}

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: "original",
    name: "Original",
    description: "The standard Jira Masala look.",
    mode: null,
    swatches: ["#FFFFFF", "#F5F5F5", "#E5E5E5", "#2563EB", "#171717"],
    ready: true,
  },
  {
    id: "sweet-shop",
    name: "Sweet Shop",
    description: "An old-fashioned sweet-shop counter: playful, but tidy.",
    mode: "light",
    swatches: ["#FFF8EE", "#FFD6E0", "#F2B8C6", "#C4213A", "#4A0E1C"],
    ready: true,
  },
  {
    id: "garden-journal",
    name: "Garden Journal",
    description: "A gardener's notebook: calm and elegant.",
    mode: "light",
    swatches: ["#F6F1E6", "#DDE5CC", "#D3CDB8", "#4F6B3F", "#A8456B"],
    ready: true,
  },
  {
    id: "scrapbook-archive",
    name: "Scrapbook Archive",
    description: "A box of kept things under a desk lamp.",
    mode: "dark",
    swatches: ["#171614", "#23211E", "#3D3933", "#E8705A", "#F0D77B"],
    ready: true,
  },
  {
    id: "creative-studio",
    name: "Creative Studio",
    description: "A design studio wall: confident and graphic.",
    mode: "light",
    swatches: ["#FBF3DC", "#FFFDF5", "#4A5A8C", "#F5D97A", "#B5461F"],
    ready: true,
  },
];

export const DEFAULT_THEME: ThemeId = "original";
export const DEFAULT_DECOR: DecorLevel = "full";

export function themeById(id: string | null | undefined): ThemeDefinition | undefined {
  return THEMES.find((t) => t.id === id);
}

/** A saved value that is unknown or not ready yet falls back to Original. */
export function resolveTheme(value: string | null | undefined): ThemeId {
  const theme = themeById(value);
  return theme && theme.ready ? theme.id : DEFAULT_THEME;
}

export function resolveDecor(value: string | null | undefined): DecorLevel {
  return (DECOR_LEVELS as readonly string[]).includes(value ?? "") ? (value as DecorLevel) : DEFAULT_DECOR;
}

/**
 * Runs inline in <head> before first paint: sets data-theme and data-decor
 * on <html> from localStorage, so there is no flash of the wrong theme.
 * Kept tiny and dependency-free; mirrors resolveTheme/resolveDecor.
 */
export function themeBootScript(): string {
  const ready = THEMES.filter((t) => t.ready).map((t) => t.id);
  return `(function(){try{var d=document.documentElement,s=localStorage,t=s.getItem(${JSON.stringify(
    THEME_STORAGE_KEY,
  )}),r=${JSON.stringify(ready)},l=${JSON.stringify(DECOR_LEVELS)},c=s.getItem(${JSON.stringify(
    DECOR_STORAGE_KEY,
  )});d.setAttribute("data-theme",r.indexOf(t)>-1?t:${JSON.stringify(DEFAULT_THEME)});d.setAttribute("data-decor",l.indexOf(c)>-1?c:${JSON.stringify(
    DEFAULT_DECOR,
  )})}catch(e){}})()`;
}
