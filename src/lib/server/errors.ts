import "server-only";

import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { AppwriteException } from "node-appwrite";

/**
 * An error that maps directly to an HTTP response. Throw it from a handler
 * (or a guard) and the global `onError` handler turns it into JSON.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 500 | 502 | 503 | 504,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const badRequest = (message = "Bad request") => new ApiError(400, message);
export const unauthorized = (message = "Unauthorized") => new ApiError(401, message);
export const forbidden = (message = "Forbidden") => new ApiError(403, message);
export const notFound = (message = "Not found") => new ApiError(404, message);
export const conflict = (message = "Conflict") => new ApiError(409, message);

export const isAppwriteNotFound = (error: unknown) =>
  error instanceof AppwriteException && error.code === 404;

export const isAppwriteConflict = (error: unknown) =>
  error instanceof AppwriteException && error.code === 409;

/**
 * Global error handler for the Hono API.
 *
 * - `ApiError` and Hono `HTTPException` keep their own status.
 * - Appwrite 404s become 404, Appwrite 400s (invalid query/structure) 400,
 *   Appwrite 401s 401 and Appwrite 409s 409.
 * - Anything else is logged and returned as a generic 500, never with a stack.
 */
export const handleApiError = (error: Error, c: Context) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.message }, error.status);
  }

  if (error instanceof HTTPException) {
    return c.json({ error: error.message || "Request failed" }, error.status);
  }

  if (error instanceof AppwriteException) {
    switch (error.code) {
      case 400:
        return c.json({ error: "Invalid request" }, 400);
      case 401:
        return c.json({ error: "Unauthorized" }, 401);
      case 404:
        return c.json({ error: "Not found" }, 404);
      case 409:
        return c.json({ error: "Conflict" }, 409);
      default:
        break;
    }
  }

  console.error("[api] Unhandled error:", error);
  return c.json({ error: "Internal server error" }, 500);
};
