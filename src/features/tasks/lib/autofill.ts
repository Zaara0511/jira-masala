import { MAX_STORY_DESCRIPTION } from "@/lib/limits";
import { toDateKey } from "@/lib/dates";

import { TaskPriority, TaskStatus } from "../types";

/**
 * Shared rules for the Create Story auto-fill (client and server). Pure
 * functions only, so the merge rules can be unit tested.
 */

export const AUTOFILL_MAX_IDEA = 2000;
export const AUTOFILL_TITLE_MAX = 80;
export const AUTOFILL_MAX_CRITERIA = 5;
export const AUTOFILL_CRITERION_MAX = 200;
export const ESTIMATE_SCALE = [1, 2, 3, 5, 8, 13] as const;
export const ACCEPTANCE_HEADING = "Acceptance criteria:";

/** What POST /api/ai/autofill returns in `data` (every field already validated). */
export interface AutofillResult {
  title: string | null;
  description: string | null;
  acceptanceCriteria: string[];
  estimate: number | null;
  estimateReason: string | null;
  projectId: string | null;
  assigneeId: string | null;
  /** YYYY-MM-DD */
  dueDate: string | null;
  priority: TaskPriority | null;
  status: TaskStatus | null;
  question: string | null;
  /** Member IDs that can be assigned, per project the caller can create stories in. */
  assignable: Record<string, string[]>;
  /** Projects (of those) where the caller may set a priority. */
  canPlan: string[];
  /**
   * With no project chosen yet, a priority and assignee the idea asked for
   * wait here; the form applies them when a project that allows them is
   * chosen. Each is valid in at least one of the caller's projects.
   */
  pending: { priority: TaskPriority | null; assigneeId: string | null; assigneeIsMe: boolean };
  /** "ai" from a model (or its cached answer); "quick" from Quick fill, without AI. */
  source?: "ai" | "quick";
}

export type AutofillErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_KEY_REJECTED"
  | "RATE_LIMITED"
  | "AI_QUOTA"
  | "AI_TIMEOUT"
  | "AI_UNUSABLE"
  | "AI_BUSY"
  | "NO_PROJECTS"
  | "FORBIDDEN"
  | "OFFLINE"
  | "INVALID"
  | "FAILED";

export const AUTOFILL_MESSAGES: Record<AutofillErrorCode, string> = {
  AI_NOT_CONFIGURED: "Auto-fill isn't set up on this server yet. You can fill in the form yourself.",
  AI_KEY_REJECTED: "The AI service refused this server's key. Ask your workspace admin to check the AI settings. You can fill in the form yourself.",
  RATE_LIMITED: "You've used Auto-fill a lot in the last minute. Wait a moment, then try again.",
  AI_QUOTA: "The AI service has reached its limit for now. Try again later, or fill in the form yourself.",
  AI_TIMEOUT: "Auto-fill took too long. Try again, or shorten your idea.",
  AI_UNUSABLE: "Couldn't turn that into a story. Try describing it in one sentence, or fill in the form yourself.",
  AI_BUSY: "The AI service is busy right now. Try again in a moment.",
  NO_PROJECTS: "You can't create stories in any project of this workspace.",
  FORBIDDEN: "Your role doesn't include AI features. You can still fill in the form yourself.",
  OFFLINE: "Couldn't reach the server. Check your internet connection and try again. Your text is kept.",
  INVALID: "Check your idea and try again.",
  FAILED: "Auto-fill isn't available right now. Your text is kept, so you can try again or fill in the form yourself.",
};

/** The form fields auto-fill can touch (acceptance criteria live in the description). */
export const AUTOFILL_FIELDS = ["name", "description", "projectId", "assigneeId", "dueDate", "priority", "weight", "status"] as const;
export const QUICK_FILL_MESSAGE = "AI is unavailable right now, so I filled in what I could find in your text.";
export const QUICK_FILL_EMPTY_MESSAGE = "AI is unavailable right now, and I couldn't find anything to fill in from your text.";

export type AutofillField = (typeof AUTOFILL_FIELDS)[number];
export type FieldValues = Partial<Record<AutofillField, unknown>>;

/** Cut text to `max` characters at a word boundary (with an ellipsis when cut). */
export function shorten(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The description text auto-fill puts in the Description box: the AI's
 * sentences, then the criteria under "Acceptance criteria:". If it would be
 * longer than the story limit, criteria are dropped from the end first,
 * then the sentences are shortened. This is only ever the AI's own text:
 * a description the user wrote is never combined or cut.
 */
export function composeDescription(description: string | null, criteria: string[], max = MAX_STORY_DESCRIPTION): string {
  const body = (description ?? "").trim();
  const items = criteria.map((c) => c.trim()).filter(Boolean);
  const build = (list: string[], text: string) =>
    [text, list.length ? `${ACCEPTANCE_HEADING}\n${list.map((c) => `- ${c}`).join("\n")}` : ""].filter(Boolean).join("\n\n");
  let list = items;
  let text = build(list, body);
  while (text.length > max && list.length > 0) {
    list = list.slice(0, -1);
    text = build(list, body);
  }
  return text.length > max ? shorten(text, max) : text;
}

/** Map a result to form values (only the fields it has). */
export function resultToFields(result: AutofillResult): FieldValues {
  const out: FieldValues = {};
  if (result.title) out.name = result.title;
  const description = composeDescription(result.description, result.acceptanceCriteria);
  if (description) out.description = description;
  if (result.projectId) out.projectId = result.projectId;
  if (result.assigneeId) out.assigneeId = result.assigneeId;
  if (result.dueDate) out.dueDate = result.dueDate;
  if (result.priority) out.priority = result.priority;
  if (result.estimate) out.weight = result.estimate;
  if (result.status) out.status = result.status;
  return out;
}

export const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || (typeof value === "string" && value.trim() === "");

/** Equal as form values (dates compare by calendar day). */
export function sameValue(field: AutofillField, a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) && isEmptyValue(b)) return true;
  if (field === "dueDate") {
    const ka = a instanceof Date || typeof a === "string" ? toDateKey(a as Date | string) : null;
    const kb = b instanceof Date || typeof b === "string" ? toDateKey(b as Date | string) : null;
    return ka !== null && ka === kb;
  }
  if (field === "weight") return Number(a) === Number(b);
  return a === b;
}

export interface AutofillPlan {
  /** Values to write now. */
  apply: FieldValues;
  /** What each written field held before (for Undo). */
  before: FieldValues;
  /** Suggestions for fields the user filled differently ("Use suggestion"). */
  offers: FieldValues;
}

/**
 * Decide what one result may change. A field is written only when it is
 * empty or still marked "AI" (a value auto-fill put there and the user has
 * not edited). A field the user edited while the request was running is
 * never written. Anything else that differs becomes an offer.
 */
export function planAutofill(input: {
  current: FieldValues;
  aiMarked: ReadonlySet<AutofillField>;
  editedWhileLoading: ReadonlySet<AutofillField>;
  proposal: FieldValues;
  /** Can this member be assigned stories in that project? */
  canAssign: (projectId: string, memberId: string) => boolean;
}): AutofillPlan {
  const { current, aiMarked, editedWhileLoading, proposal, canAssign } = input;
  const apply: FieldValues = {};
  const before: FieldValues = {};
  const offers: FieldValues = {};
  const replaceable = (f: AutofillField) => !editedWhileLoading.has(f) && (isEmptyValue(current[f]) || aiMarked.has(f));
  const userAssignee = !replaceable("assigneeId") && !isEmptyValue(current.assigneeId) ? String(current.assigneeId) : null;

  for (const field of AUTOFILL_FIELDS) {
    if (!(field in proposal) || isEmptyValue(proposal[field])) continue;
    const value = proposal[field];
    if (sameValue(field, current[field], value)) continue;
    // A project the user's own assignee can't work in is offered, not applied.
    const blocksAssignee = field === "projectId" && userAssignee !== null && !canAssign(String(value), userAssignee);
    if (replaceable(field) && !blocksAssignee) {
      apply[field] = value;
      before[field] = current[field];
    } else {
      offers[field] = value;
    }
  }

  // The assignee must be allowed in the project the form will end up with.
  const finalProject = (apply.projectId ?? current.projectId) as string | undefined;
  for (const bucket of [apply, offers]) {
    if (bucket.assigneeId === undefined) continue;
    if (!finalProject || !canAssign(finalProject, String(bucket.assigneeId))) {
      delete bucket.assigneeId;
      if (bucket === apply) delete before.assigneeId;
    }
  }
  return { apply, before, offers };
}
