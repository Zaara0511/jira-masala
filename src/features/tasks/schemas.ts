import { z } from "zod";

import { MAX_STORY_DESCRIPTION, MAX_STORY_NAME } from "@/lib/limits";

import { TaskStatus } from "./types";

export const createTaskSchema = z.object({
  name: z
    .string({ required_error: "Required" })
    .trim()
    .min(1, "Required")
    .max(MAX_STORY_NAME, `Must be ${MAX_STORY_NAME} characters or fewer`),
  status: z.nativeEnum(TaskStatus, { required_error: "Required" }),
  workspaceId: z.string().trim().min(1, "Required"),
  projectId: z.string({ required_error: "Required" }).trim().min(1, "Required"),
  // BUG-25: an empty date says "Required", not "Invalid date".
  dueDate: z.coerce.date({
    errorMap: (issue, ctx) =>
      ctx.data === undefined || ctx.data === null || ctx.data === ""
        ? { message: "Required" }
        : { message: issue.code === "invalid_date" ? "Enter a valid date" : ctx.defaultError },
  }),
  assigneeId: z.string({ required_error: "Required" }).trim().min(1, "Required"),
  description: z.string().max(MAX_STORY_DESCRIPTION, `Must be ${MAX_STORY_DESCRIPTION} characters or fewer`).optional(),
  weight: z
    .preprocess(
      (val) => (val === "" || val === null || val === undefined ? undefined : Number(val)),
      z.number().int().min(1).max(13).optional()
    ),
});

/** PATCH payload: every field optional. `workspaceId` is accepted only if unchanged. */
export const updateTaskSchema = createTaskSchema.partial();
