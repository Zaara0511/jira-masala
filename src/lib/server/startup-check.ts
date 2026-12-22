import "server-only";

/**
 * Settings the server cannot run without. Checked once at server start
 * (src/instrumentation.ts), never during `next build`, so a build machine
 * needs no secrets. Messages name the variable, never its value.
 */
export function missingServerSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const required = [
    "NEXT_APPWRITE_KEY",
    "NEXT_PUBLIC_APPWRITE_ENDPOINT",
    "NEXT_PUBLIC_APPWRITE_PROJECT",
    "NEXT_PUBLIC_APPWRITE_DATABASE_ID",
  ];
  return required.filter((name) => !env[name]);
}

export function assertServerSettings(env: NodeJS.ProcessEnv = process.env) {
  const missing = missingServerSettings(env);
  if (missing.length > 0) {
    throw new Error(
      `Jira Masala cannot start: missing ${missing.join(", ")}. ` +
        "All database and file access uses the server API key (NEXT_APPWRITE_KEY); set it in the server environment.",
    );
  }
}

/**
 * Called from instrumentation at server start. Next.js only logs an error
 * thrown there and keeps answering every request with 500, so exit instead:
 * the deploy fails visibly and the previous version keeps serving.
 */
export function exitIfServerSettingsMissing(env: NodeJS.ProcessEnv = process.env) {
  try {
    assertServerSettings(env);
  } catch (error) {
    console.error(`[startup] ${(error as Error).message}`);
    process.exit(1);
  }
}
