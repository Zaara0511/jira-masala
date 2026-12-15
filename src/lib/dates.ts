/**
 * Date-only semantics for due dates (POT-02, POT-03, BUG-15).
 *
 * A due date is a calendar day, not an instant. The canonical representation
 * is a "date key" (`YYYY-MM-DD`), stored in Appwrite as UTC midnight of that
 * day (`YYYY-MM-DDT00:00:00.000Z`). A date key means the same day for every
 * viewer, in every timezone, on the server and in the browser.
 *
 * "Today" is always evaluated in the user's timezone (sent by the browser);
 * the server falls back to UTC when it does not know it.
 *
 * Legacy data: before this change the date picker's *local* midnight was
 * stored as an instant (Dec 17 picked in IST → 2026-12-16T18:30:00Z). Such
 * values are mapped to the nearest UTC midnight, which recovers the intended
 * day for every timezone between UTC-11:59 and UTC+11:59.
 * `scripts/normalize-due-dates.ts` rewrites them once in the database.
 */

export type DateKey = string;

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

export function isDateKey(value: unknown): value is DateKey {
  if (typeof value !== "string") return false;
  const m = value.match(DATE_KEY);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Date key of a local calendar date (e.g. the value of a date picker). */
export function localDateToKey(date: Date): DateKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function utcDateToKey(date: Date): DateKey {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * Normalise any stored or submitted due-date value to a date key.
 * Accepts a date key, a canonical/legacy ISO instant, or a Date.
 * Returns null for empty or unparseable input.
 */
export function toDateKey(value: string | Date | null | undefined): DateKey | null {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : localDateToKey(value);
  }

  const trimmed = value.trim();
  if (isDateKey(trimmed)) return trimmed;

  // A date-only prefix such as "2026-12-25T..." from the model: when the time
  // part is exactly midnight in UTC, take the date as written.
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  const instant = new Date(ms);

  if (ms % DAY_MS === 0) return utcDateToKey(instant);

  // Legacy local-midnight instant: round to the nearest UTC midnight.
  return utcDateToKey(new Date(Math.round(ms / DAY_MS) * DAY_MS));
}

/** The value written to Appwrite for a date key. */
export function dateKeyToStorage(key: DateKey): string {
  return `${key}T00:00:00.000Z`;
}

/** A local Date at midnight of the given day, for date pickers and calendars. */
export function dateKeyToLocalDate(key: DateKey): Date {
  const m = key.match(DATE_KEY)!;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

/** Convenience: stored/legacy value → local Date for display, or null. */
export function dueDateToLocalDate(value: string | null | undefined): Date | null {
  const key = toDateKey(value);
  return key ? dateKeyToLocalDate(key) : null;
}

/** Return the timezone if the runtime recognises it, else null. */
export function validTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return null;
  }
}

/** Today's date key in `timeZone` (defaults to UTC). */
export function todayKey(timeZone: string = "UTC", now: Date = new Date()): DateKey {
  const tz = validTimeZone(timeZone) ?? "UTC";
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Whole calendar days from `from` to `to` (positive when `to` is later). */
export function diffDateKeys(to: DateKey, from: DateKey): number {
  const a = Date.parse(dateKeyToStorage(to));
  const b = Date.parse(dateKeyToStorage(from));
  return Math.round((a - b) / DAY_MS);
}

export function addDaysToKey(key: DateKey, days: number): DateKey {
  return utcDateToKey(new Date(Date.parse(dateKeyToStorage(key)) + days * DAY_MS));
}

/** The browser's IANA timezone, e.g. "Asia/Calcutta". */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export interface RelativeDue {
  /** e.g. "in 4 days", "2 years ago", "Today", "Tomorrow", "Yesterday" */
  label: string;
  /** Calendar days until the due date; negative when overdue. */
  days: number;
  overdue: boolean;
}

/**
 * Human relative wording for a due date (BUG-27, POT-03): counted in
 * calendar days in the viewer's timezone, never in elapsed hours.
 */
export function relativeDue(value: string | null | undefined, today: DateKey): RelativeDue | null {
  const key = toDateKey(value);
  if (!key) return null;
  const days = diffDateKeys(key, today);

  let label: string;
  if (days === 0) label = "Today";
  else if (days === 1) label = "Tomorrow";
  else if (days === -1) label = "Yesterday";
  else {
    const abs = Math.abs(days);
    let amount: string;
    if (abs < 14) amount = `${abs} days`;
    else if (abs < 60) amount = `${Math.round(abs / 7)} weeks`;
    else if (abs < 365) amount = `${Math.round(abs / 30)} months`;
    else {
      const years = Math.round(abs / 365);
      amount = years === 1 ? "1 year" : `${years} years`;
    }
    label = days > 0 ? `in ${amount}` : `${amount} ago`;
  }

  return { label, days, overdue: days < 0 };
}
