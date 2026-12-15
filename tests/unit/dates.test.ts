import { afterEach, describe, expect, it } from "vitest";

import {
  dateKeyToLocalDate,
  dateKeyToStorage,
  diffDateKeys,
  localDateToKey,
  relativeDue,
  toDateKey,
  todayKey,
} from "@/lib/dates";

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe("POT-02: due dates are calendar days, independent of timezone", () => {
  it("keeps a picked day stable across browser timezones", () => {
    for (const tz of ["Asia/Calcutta", "America/Los_Angeles", "UTC", "Pacific/Auckland", "America/Sao_Paulo"]) {
      process.env.TZ = tz;
      const picked = new Date(2026, 11, 17); // Dec 17, local midnight in that tz
      const key = localDateToKey(picked);
      expect(key, tz).toBe("2026-12-17");
      expect(dateKeyToStorage(key)).toBe("2026-12-17T00:00:00.000Z");
      // Rendering it again in any other timezone gives Dec 17.
      for (const viewer of ["Asia/Calcutta", "America/New_York", "UTC"]) {
        process.env.TZ = viewer;
        expect(dateKeyToLocalDate(key).getDate(), `${tz} → ${viewer}`).toBe(17);
      }
    }
  });

  it("recovers the intended day from legacy local-midnight instants", () => {
    // Dec 17 picked in IST (UTC+5:30) was stored as Dec 16 18:30Z.
    expect(toDateKey("2026-12-16T18:30:00.000+00:00")).toBe("2026-12-17");
    // Dec 17 picked in PST (UTC-8) was stored as Dec 17 08:00Z.
    expect(toDateKey("2026-12-17T08:00:00.000Z")).toBe("2026-12-17");
    // Canonical values and plain keys pass through unchanged.
    expect(toDateKey("2026-12-17T00:00:00.000+00:00")).toBe("2026-12-17");
    expect(toDateKey("2026-12-17")).toBe("2026-12-17");
  });

  it("rejects invalid input", () => {
    expect(toDateKey("")).toBeNull();
    expect(toDateKey("not a date")).toBeNull();
    expect(toDateKey(null)).toBeNull();
  });
});

describe("todayKey uses the viewer's timezone", () => {
  it("returns different days either side of the date line at the same instant", () => {
    const instant = new Date("2026-12-15T20:00:00Z"); // 01:30 Dec 16 in IST
    expect(todayKey("Asia/Calcutta", instant)).toBe("2026-12-16");
    expect(todayKey("UTC", instant)).toBe("2026-12-15");
    expect(todayKey("America/Los_Angeles", instant)).toBe("2026-12-15");
  });

  it("falls back to UTC for an unknown timezone", () => {
    expect(todayKey("Not/AZone", new Date("2026-12-15T23:00:00Z"))).toBe("2026-12-15");
  });
});

describe("POT-03 / BUG-27: relative wording counts calendar days", () => {
  it("says 'in 2 days' at 23:00 on Dec 15 for a story due Dec 17", () => {
    // The old code counted elapsed hours and said "in 1 day".
    const today = todayKey("Asia/Calcutta", new Date("2026-12-15T17:30:00Z")); // 23:00 IST
    expect(today).toBe("2026-12-15");
    expect(relativeDue("2026-12-17", today)).toEqual({ label: "in 2 days", days: 2, overdue: false });
  });

  it("adds 'ago' and flags overdue for past dates", () => {
    const r = relativeDue("2024-12-10", "2026-12-15");
    expect(r?.label).toBe("2 years ago");
    expect(r?.overdue).toBe(true);
  });

  it("uses Today / Tomorrow / Yesterday", () => {
    expect(relativeDue("2026-12-15", "2026-12-15")?.label).toBe("Today");
    expect(relativeDue("2026-12-16", "2026-12-15")?.label).toBe("Tomorrow");
    expect(relativeDue("2026-12-14", "2026-12-15")).toMatchObject({ label: "Yesterday", overdue: true });
  });

  it("counts across month and DST boundaries without drift", () => {
    expect(diffDateKeys("2027-03-15", "2027-03-10")).toBe(5); // US DST starts 2027-03-14
    expect(diffDateKeys("2027-01-01", "2026-12-31")).toBe(1);
  });
});
