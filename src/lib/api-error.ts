/**
 * Read the `{ error }` message from a failed API response, so the UI can
 * show "Only workspace admins can …" instead of a generic failure (BUG-21).
 */
export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.clone().json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Not JSON: use the fallback.
  }
  if (response.status === 401) return "Your session has expired. Please sign in again.";
  return fallback;
}
