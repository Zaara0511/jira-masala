import { z } from "zod";

import { MAX_EMAIL, MAX_PASSWORD, MAX_USER_NAME, MIN_PASSWORD } from "@/lib/limits";

// BUG-25: an empty field says "Required" before any format message.
const email = z
  .string({ required_error: "Required" })
  .trim()
  .min(1, "Required")
  .max(MAX_EMAIL, "Email is too long")
  .email("Enter a valid email address");

export const loginSchema = z.object({
  email,
  password: z.string({ required_error: "Required" }).min(1, "Required").max(MAX_PASSWORD, "Password is too long"),
});

export const registerSchema = z.object({
  name: z
    .string({ required_error: "Required" })
    .trim()
    .min(1, "Required")
    .max(MAX_USER_NAME, `Must be ${MAX_USER_NAME} characters or fewer`),
  email,
  password: z
    .string({ required_error: "Required" })
    .min(1, "Required")
    .min(MIN_PASSWORD, `Minimum of ${MIN_PASSWORD} characters required`)
    .max(MAX_PASSWORD, `Must be ${MAX_PASSWORD} characters or fewer`),
});
