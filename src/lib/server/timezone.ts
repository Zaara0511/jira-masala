import "server-only";

import type { Context } from "hono";

import { validTimeZone } from "@/lib/dates";

/** The caller's IANA timezone from the `x-timezone` header, or "UTC". */
export function getRequestTimeZone(c: Context, fallback?: string | null): string {
  return validTimeZone(c.req.header("x-timezone")) ?? validTimeZone(fallback) ?? "UTC";
}
