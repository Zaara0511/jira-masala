import { z } from "zod";

import { isDateKey } from "@/lib/dates";

import { SPRINT_NAME_MAX, SPRINT_STORIES_MAX, sprintDatesError } from "./lib/sprints";

const name = z.string().trim().min(1, "Enter a name").max(SPRINT_NAME_MAX, `At most ${SPRINT_NAME_MAX} characters`);
const dateKey = z.string().refine(isDateKey, "Enter a valid date (YYYY-MM-DD)");

const datesInOrder = (v: { startDate?: string | null; endDate?: string | null }, ctx: z.RefinementCtx) => {
  const error = sprintDatesError(v.startDate, v.endDate);
  if (error) ctx.addIssue({ code: "custom", message: error, path: ["endDate"] });
};

export const createSprintSchema = z
  .object({ projectId: z.string().trim().min(1).max(36), name, startDate: dateKey.optional(), endDate: dateKey.optional() })
  .strict()
  .superRefine(datesInOrder);

export const updateSprintSchema = z
  .object({ name: name.optional(), startDate: dateKey.nullable().optional(), endDate: dateKey.nullable().optional() })
  .strict()
  .superRefine(datesInOrder);

export const completeSprintSchema = z
  .object({ moveTo: z.enum(["backlog", "sprint"]), targetSprintId: z.string().trim().min(1).max(36).optional() })
  .strict()
  .refine((v) => v.moveTo === "backlog" || !!v.targetSprintId, { message: "Choose the sprint to move unfinished stories to", path: ["targetSprintId"] });

export const sprintStoriesSchema = z
  .object({ taskIds: z.array(z.string().trim().min(1).max(36)).min(1).max(SPRINT_STORIES_MAX) })
  .strict()
  .transform((v) => ({ taskIds: Array.from(new Set(v.taskIds)) }));
