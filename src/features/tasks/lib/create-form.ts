import { PRIORITY_LABEL } from "@/lib/story-scales";

import { TaskPriority, TaskStatus } from "../types";

/**
 * Pure helpers for the Create story form: which required fields are still
 * empty, what to say about them, what is waiting for a project, and whether
 * the form holds anything worth asking about before it closes.
 */

/** Required fields, in the order they appear in the form. */
export const REQUIRED_FIELDS = ["name", "dueDate", "status", "projectId", "assigneeId"] as const;
export type RequiredField = (typeof REQUIRED_FIELDS)[number];

const ADD: Record<RequiredField, string> = {
  name: "a story name",
  dueDate: "a due date",
  status: "a status",
  projectId: "a project",
  assigneeId: "an assignee",
};
const NEEDED: Record<RequiredField, string> = {
  name: "story name",
  dueDate: "due date",
  status: "status",
  projectId: "project",
  assigneeId: "assignee",
};

const empty = (value: unknown) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");

export function missingRequired(values: Partial<Record<RequiredField, unknown>>): RequiredField[] {
  return REQUIRED_FIELDS.filter((field) => empty(values[field]));
}

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** "Add a due date to create this story." (shown beside Create story). */
export function submitHint(missing: RequiredField[]): string | null {
  return missing.length ? `Add ${list(missing.map((f) => ADD[f]))} to create this story.` : null;
}

/** "Still needed: project, due date" (shown after Auto-fill). */
export function stillNeeded(missing: RequiredField[]): string | null {
  return missing.length ? `Still needed: ${missing.map((f) => NEEDED[f]).join(", ")}` : null;
}

/** "Choose a project to apply: Urgent, assigned to you". */
export function pendingMessage(pending: { priority: TaskPriority | null; assignee: string | null }): string | null {
  const parts = [
    pending.priority ? (PRIORITY_LABEL[pending.priority] ?? pending.priority) : null,
    pending.assignee ? `assigned to ${pending.assignee}` : null,
  ].filter(Boolean);
  return parts.length ? `Choose a project to apply: ${parts.join(", ")}` : null;
}

export interface FormSnapshot {
  name?: string;
  description?: string;
  projectId?: string;
  status?: TaskStatus;
  assigneeId?: string;
  dueDate?: Date;
  priority?: TaskPriority | null;
  weight?: unknown;
}

/** Anything typed or chosen beyond what the form opened with? */
export function formHasContent(
  values: FormSnapshot,
  defaults: { projectId?: string | null; status?: TaskStatus | null },
  extra: { idea: string; blockers: number },
): boolean {
  if (extra.idea.trim() || extra.blockers > 0) return true;
  if (!empty(values.name) || !empty(values.description)) return true;
  if (values.dueDate || !empty(values.assigneeId) || !empty(values.weight)) return true;
  if (values.priority && values.priority !== TaskPriority.NONE) return true;
  if (!empty(values.projectId) && values.projectId !== (defaults.projectId ?? undefined)) return true;
  if (!empty(values.status) && values.status !== (defaults.status ?? undefined)) return true;
  return false;
}
