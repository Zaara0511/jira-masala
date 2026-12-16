import { z } from "zod";

import { MAX_PROJECT_NAME } from "@/lib/limits";

/**
 * Icon field. On the wire: a File (replace), "" (remove) or absent (keep).
 * In the edit form, `null` means the user pressed "Remove Image".
 */
const imageField = z
  .union([z.instanceof(File), z.string()])
  .nullable()
  .optional();

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Required")
    .max(MAX_PROJECT_NAME, `Must be ${MAX_PROJECT_NAME} characters or fewer`),
  image: imageField,
  workspaceId: z.string().min(1, "Required"),
});

export const updateProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Required")
    .max(MAX_PROJECT_NAME, `Must be ${MAX_PROJECT_NAME} characters or fewer`)
    .optional(),
  image: imageField,
});
