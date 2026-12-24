import { describe, expect, it } from "vitest";

import { THEMES, resolveDecor, resolveTheme, themeBootScript } from "@/lib/themes";

/** Runs the pre-paint script against a fake <html> and localStorage. */
function boot(stored: Record<string, string | null>, throwing = false) {
  const attrs: Record<string, string> = {};
  const documentElement = { setAttribute: (k: string, v: string) => (attrs[k] = v) };
  const localStorage = {
    getItem: (k: string) => {
      if (throwing) throw new Error("blocked");
      return stored[k] ?? null;
    },
  };
  new Function("document", "localStorage", themeBootScript())({ documentElement }, localStorage);
  return attrs;
}

describe("theme config", () => {
  it("has the five themes, each with five swatches; only Original follows Light/Dark", () => {
    expect(THEMES.map((t) => t.id)).toEqual(["original", "sweet-shop", "garden-journal", "scrapbook-archive", "creative-studio"]);
    for (const t of THEMES) expect(t.swatches).toHaveLength(5);
    expect(THEMES.filter((t) => t.mode === null).map((t) => t.id)).toEqual(["original"]);
    expect(THEMES.find((t) => t.id === "scrapbook-archive")?.mode).toBe("dark");
  });

  it("accepts every finished theme and falls back to Original for unknown values", () => {
    for (const t of THEMES) expect(t.ready).toBe(true);
    expect(resolveTheme("sweet-shop")).toBe("sweet-shop");
    expect(resolveTheme("garden-journal")).toBe("garden-journal");
    expect(resolveTheme("scrapbook-archive")).toBe("scrapbook-archive");
    expect(resolveTheme("creative-studio")).toBe("creative-studio");
    expect(resolveTheme("nope")).toBe("original");
    expect(resolveTheme(null)).toBe("original");
    expect(resolveDecor("minimal")).toBe("minimal");
    expect(resolveDecor("loud")).toBe("full");
  });
});

describe("pre-paint script", () => {
  it("applies a saved, ready theme and decoration level", () => {
    expect(boot({ "jm-theme": "sweet-shop", "jm-decor": "off" })).toEqual({ "data-theme": "sweet-shop", "data-decor": "off" });
  });

  it("uses the defaults for missing or invalid values", () => {
    expect(boot({})).toEqual({ "data-theme": "original", "data-decor": "full" });
    expect(boot({ "jm-theme": "\"><script>", "jm-decor": "x" })).toEqual({ "data-theme": "original", "data-decor": "full" });
    expect(boot({ "jm-theme": "creative-studio" })).toEqual({ "data-theme": "creative-studio", "data-decor": "full" });
    expect(boot({ "jm-theme": "Garden-Journal" })).toEqual({ "data-theme": "original", "data-decor": "full" });
  });

  it("never throws when storage is unavailable", () => {
    expect(() => boot({}, true)).not.toThrow();
  });
});
