import { z } from "zod";

import { MAX_WORKSPACE_NAME } from "@/lib/limits";

const imageField = z
  .union([
    z.instanceof(File),
    z.string().transform((value) => (value === "" ? "" : value)),
  ])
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
