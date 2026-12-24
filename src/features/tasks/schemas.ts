import { z } from "zod";

import { dateKeyToStorage, toDateKey } from "@/lib/dates";
import { MAX_STORY_DESCRIPTION, MAX_STORY_NAME } from "@/lib/limits";

import { TaskPriority, TaskStatus } from "./types";

const name = z
  .string({ error: "Required" })
  .trim()
  .min(1, "Required")
  .max(MAX_STORY_NAME, `Must be ${MAX_STORY_NAME} characters or fewer`);

const description = z
  .string()
  .max(MAX_STORY_DESCRIPTION, `Must be ${MAX_STORY_DESCRIPTION} characters or fewer`)
  .optional();

/** Estimate in points, stored as `weight` (see src/lib/story-scales.ts). */
const weight = z.preprocess(
  (val) => (val === "" || val === null || val === undefined ? undefined : Number(val)),
  z.number().int().min(1).max(13).optional(),
);

/** Optional priority; omitted means "no priority". */
const priority = z.enum(TaskPriority).optional();

/**
 * Due date sent to the API: a `YYYY-MM-DD` date key (preferred) or an ISO
 * string. It is normalised to the canonical stored form, UTC midnight of
 * that calendar day (see src/lib/dates.ts, POT-02).
 */
export const dueDateField = z
  .union([z.string(), z.date()], { error: "Required" })
  .transform((value, ctx) => {
    if (value === "") {
      ctx.addIssue({ code: "custom", message: "Required" });
      return z.NEVER;
    }
    const key = toDateKey(value);
    if (!key) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date" });
      return z.NEVER;
    }
    return dateKeyToStorage(key);
  });

/**
 * Client-generated idempotency key (BUG-05). When present it becomes the
 * document ID, so repeating the same request can never create a duplicate.
 */
export const requestIdField = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/, "Invalid request ID")
  .optional();

/** Server-side schema for POST /api/tasks. */
export const createTaskSchema = z.object({
  name,
  status: z.enum(TaskStatus, { error: "Required" }),
  workspaceId: z.string().trim().min(1, "Required"),
  projectId: z.string({ error: "Required" }).trim().min(1, "Required"),
  dueDate: dueDateField,
  assigneeId: z.string({ error: "Required" }).trim().min(1, "Required"),
  description,
  weight,
  priority,
  requestId: requestIdField,
});

/** PATCH payload: every field optional. `workspaceId` is accepted only if unchanged. */
export const updateTaskSchema = createTaskSchema.omit({ requestId: true }).partial().extend({
  /**
   * POT-04: the `$updatedAt` the client last saw. When given and the story
   * has changed since, the update is rejected with 409 instead of silently
   * overwriting a newer change.
   */
  expectedUpdatedAt: z.string().optional(),
});

/**
 * Client form schema (create / edit dialogs). The date picker yields a local
 * Date; the form converts it to a date key before calling the API.
 * BUG-25: every empty required field says "Required".
 */
export const taskFormSchema = z.object({
  name,
  status: z.enum(TaskStatus, { error: "Required" }),
  projectId: z.string({ error: "Required" }).trim().min(1, "Required"),
  dueDate: z.date({ error: "Required" }),
  assigneeId: z.string({ error: "Required" }).trim().min(1, "Required"),
  description,
  weight,
  priority,
});

export type TaskFormValues = z.output<typeof taskFormSchema>;
/** Raw form state before parsing (the weight select may hold a string). */
export type TaskFormInput = z.input<typeof taskFormSchema>;
