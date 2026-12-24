import { z } from "zod";

import { EPIC_COLORS, EPIC_NAME_MAX, EPIC_STORIES_MAX } from "./lib/epics";

const name = z.string().trim().min(1, "Enter a name").max(EPIC_NAME_MAX, `At most ${EPIC_NAME_MAX} characters`);
const color = z.enum(EPIC_COLORS);

export const createEpicSchema = z.object({ projectId: z.string().trim().min(1).max(36), name, color }).strict();
export const updateEpicSchema = z.object({ name: name.optional(), color: color.optional() }).strict();
export const epicStoriesSchema = z
  .object({ taskIds: z.array(z.string().trim().min(1).max(36)).min(1).max(EPIC_STORIES_MAX) })
  .strict()
  .transform((v) => ({ taskIds: Array.from(new Set(v.taskIds)) }));
