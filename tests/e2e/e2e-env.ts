/** Environment for the E2E build and server (shared by config and fixtures). */
export const EMULATOR_PORT = 4010;
export const APP_PORT = 3100;
export const EMULATOR_URL = `http://127.0.0.1:${EMULATOR_PORT}/v1`;
export const APP_URL = `http://localhost:${APP_PORT}`;

/**
 * Optional features in this run: E2E_FEATURES=all (default) or none. The
 * suite runs in both modes: `npm run test:e2e` and
 * `E2E_FEATURES=none npm run test:e2e` (the build differs, NEXT_PUBLIC_*
 * values are built in). With "none" the emulator has no feature schema.
 */
export const E2E_FEATURES = process.env.E2E_FEATURES === "none" ? "none" : "all";
export const SPRINTS_ON = E2E_FEATURES === "all";
export const EPICS_ON = E2E_FEATURES === "all";

export const e2eEnv: Record<string, string> = {
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_PUBLIC_APP_URL: APP_URL,
  NEXT_PUBLIC_APPWRITE_ENDPOINT: EMULATOR_URL,
  NEXT_PUBLIC_APPWRITE_PROJECT: "test-project",
  NEXT_APPWRITE_KEY: "test-api-key",
  NEXT_PUBLIC_APPWRITE_DATABASE_ID: "db",
  NEXT_PUBLIC_APPWRITE_WORKSPACES_ID: "workspaces",
  NEXT_PUBLIC_APPWRITE_MEMBERS_ID: "members",
  NEXT_PUBLIC_APPWRITE_PROJECTS_ID: "projects",
  NEXT_PUBLIC_APPWRITE_TASKS_ID: "tasks",
  NEXT_PUBLIC_APPWRITE_ACTIVITIES_ID: "activities",
  NEXT_PUBLIC_APPWRITE_NOTIFICATIONS_ID: "notifications",
  NEXT_PUBLIC_APPWRITE_COMMENTS_ID: "comments",
  NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID: "dependencies",
  NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID: "projectMembers",
  NEXT_PUBLIC_APPWRITE_IMAGES_BUCKET_ID: "images",
  ...(SPRINTS_ON ? { NEXT_PUBLIC_APPWRITE_SPRINTS_ID: "sprints" } : {}),
  ...(EPICS_ON ? { NEXT_PUBLIC_APPWRITE_EPICS_ID: "epics" } : {}),
  AI_PROVIDER: "mock",
  ALLOW_MOCK_AI: "1",
  // A "slow" prompt stalls the scripted model for 8 s; the first-chunk
  // timeout fires after 4 s so the timeout UI can be tested quickly.
  MOCK_AI_SLOW_MS: "8000",
  AI_FIRST_CHUNK_TIMEOUT_MS: "4000",
};
