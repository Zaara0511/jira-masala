import { describe, expect, it } from "vitest";

import { readSavedTheme } from "@/components/themes/theme-context";

/**
 * Ending a homepage theme preview restores the theme saved in this browser,
 * read fresh from storage (not always Original). The full behaviour (Log in,
 * Get started, Back, another tab) is covered in tests/e2e/homepage.spec.ts.
 */
describe("readSavedTheme", () => {
  const storage = (value: string | null) => ({ getItem: () => value });

  it("returns the saved theme", () => {
    expect(readSavedTheme(storage("garden-journal"))).toBe("garden-journal");
  });

  it("falls back to Original for nothing saved, an unknown value or no storage", () => {
    expect(readSavedTheme(storage(null))).toBe("original");
    expect(readSavedTheme(storage("neon"))).toBe("original");
    expect(readSavedTheme(null)).toBe("original");
  });

  it("falls back to Original when storage throws (private mode)", () => {
    expect(readSavedTheme({ getItem: () => { throw new Error("denied"); } })).toBe("original");
  });
});
