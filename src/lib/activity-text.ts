/**
 * Display wording for activity and notification text (QA-14, QA-15).
 *
 * Older entries were stored with "task" wording and raw statuses
 * (IN_PROGRESS). This rewrites only the exact phrases the app itself
 * generated, so a story *named* "Task force" or "IN_PROGRESS fix" is never
 * changed. Stored values stay as they are.
 */

const STATUS_LABEL: Record<string, string> = {
  BACKLOG: "Backlog",
  TODO: "Todo",
  IN_PROGRESS: "In Progress",
  IN_REVIEW: "In Review",
  DONE: "Done",
};

const STATUS = "(BACKLOG|TODO|IN_PROGRESS|IN_REVIEW|DONE)";

/** "IN_PROGRESS" → "In Progress"; anything else unchanged. */
export const statusLabel = (status: string) => STATUS_LABEL[status] ?? status;

export const storiesCount = (n: number) => `${n} ${n === 1 ? "story" : "stories"}`;

const RULES: Array<[RegExp, (...groups: string[]) => string]> = [
  [/^Task (created|updated|deleted)$/, (verb) => `Story ${verb}`],
  [/^Reordered (\d+) task\(s\)$/, (n) => `Reordered ${storiesCount(Number(n))}`],
  [/^Task assigned to you$/, () => "Story assigned to you"],
  [/^Task status changed$/, () => "Story status changed"],
  [/^New comment on your task$/, () => "New comment on your story"],
];

export function formatActivityText(text: string | null | undefined): string {
  if (!text) return "";
  for (const [pattern, replace] of RULES) {
    const m = text.match(pattern);
    if (m) return replace(...m.slice(1));
  }
  return text
    // "Status changed from IN_PROGRESS to DONE" (also inside "…, Assignee changed")
    .replace(new RegExp(`Status changed from ${STATUS} to ${STATUS}`, "g"), (_, a, b) => `Status changed from ${statusLabel(a)} to ${statusLabel(b)}`)
    // Notification message: `X changed status of "Name" to IN_PROGRESS.` (the status is at the very end)
    .replace(new RegExp(`( changed status of ".*" to )${STATUS}(\\.)$`), (_, lead, s, dot) => `${lead}${statusLabel(s)}${dot}`);
}
