import { format } from "date-fns";

/** "Dec 24", or "Dec 24, 2027" when the day is not in the current year. */
export function shortDay(day: Date, now: Date = new Date()): string {
  return format(day, day.getFullYear() === now.getFullYear() ? "MMM d" : "MMM d, yyyy");
}

/** "December 24th, 2026": the full form, for tooltips and screen readers. */
export function fullDay(day: Date): string {
  return format(day, "PPP");
}
