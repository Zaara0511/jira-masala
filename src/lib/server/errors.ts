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
 * Data calls use the server API key (F2), so an Appwrite 401/403 on them
 * means the key is invalid, expired or missing a permission: a server
 * configuration problem, not the user's session. (Bad sessions are caught
 * earlier, in sessionMiddleware, and wrong passwords in the auth routes.)
 */
export const isKeyPermissionError = (error: unknown) =>
  (error instanceof AppwriteException && (error.code === 401 || error.code === 403)) ||
  (error instanceof Error && error.name === "ServerConfigError");

/** Shown to users when the server key cannot do what is needed. */
export const SERVER_CONFIG_MESSAGE = "The server is not configured correctly. Please try again later or contact the workspace admin.";

/**
 * A one-line description of an error that is safe to log: name, Appwrite
 * code and type, and message. Never the raw Appwrite response, headers or
 * stack, and the API key is redacted if it ever appears.
 */
export function safeErrorSummary(error: unknown): string {
  let text: string;
  if (error instanceof AppwriteException) {
    text = `AppwriteException ${error.code}${error.type ? ` ${error.type}` : ""}: ${error.message}`;
  } else if (error instanceof Error) {
    text = `${error.name}: ${error.message}`;
  } else {
    text = String(error);
  }
  const key = process.env.NEXT_APPWRITE_KEY;
  if (key) text = text.split(key).join("[redacted]");
  return text.slice(0, 500);
}

/**
 * Global error handler for the Hono API.
 *
 * - `ApiError` and Hono `HTTPException` keep their own status.
 * - Appwrite 404s become 404, Appwrite 400s (invalid query/structure) 400
 *   and Appwrite 409s 409. Appwrite 401/403 means the server key is wrong or
 *   lacks a permission: a 500 with a clear message (never a sign-out).
 * - Anything else is logged and returned as a generic 500, never with a stack.
 */
export const handleApiError = (error: Error, c: Context) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.message }, error.status);
  }

  if (error instanceof HTTPException) {
    return c.json({ error: error.message || "Request failed" }, error.status);
  }

  if (isKeyPermissionError(error)) {
    // 500, not 401: the user's session is fine, so they must not be signed out.
    console.error("[api] Server API key problem:", safeErrorSummary(error));
    return c.json({ error: SERVER_CONFIG_MESSAGE }, 500);
  }

  if (error instanceof AppwriteException) {
    switch (error.code) {
      case 400:
        return c.json({ error: "Invalid request" }, 400);
      case 404:
        return c.json({ error: "Not found" }, 404);
      case 409:
        return c.json({ error: "Conflict" }, 409);
      default:
        break;
    }
  }

  console.error("[api] Unhandled error:", safeErrorSummary(error));
  return c.json({ error: "Internal server error" }, 500);
};
