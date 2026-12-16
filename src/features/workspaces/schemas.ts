import { z } from "zod";

import { MAX_WORKSPACE_NAME } from "@/lib/limits";

/**
 * Icon field. On the wire: a File (replace), "" (remove) or absent (keep).
 * In the edit form, `null` means the user pressed "Remove Image".
 */
const imageField = z
  .union([z.instanceof(File), z.string()])
  .nullable()
  .optional();

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Required")
    .max(MAX_WORKSPACE_NAME, `Must be ${MAX_WORKSPACE_NAME} characters or fewer`),
  image: imageField,
});

export const updateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Required")
    .max(MAX_WORKSPACE_NAME, `Must be ${MAX_WORKSPACE_NAME} characters or fewer`)
    .optional(),
  image: imageField,
});
