/**
 * Runs once when a Next.js server starts. Fails fast when the server API key
 * (or another required setting) is missing, instead of failing on the first
 * request. Skipped during `next build`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { exitIfServerSettingsMissing } = await import("@/lib/server/startup-check");
  exitIfServerSettingsMissing();
}
