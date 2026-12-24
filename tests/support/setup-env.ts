// Point the app's Appwrite configuration at the in-memory emulator.
process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT = "http://appwrite.test/v1";
process.env.NEXT_PUBLIC_APPWRITE_PROJECT = "test-project";
process.env.NEXT_APPWRITE_KEY = "test-api-key";
process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID = "db";
process.env.NEXT_PUBLIC_APPWRITE_WORKSPACES_ID = "workspaces";
process.env.NEXT_PUBLIC_APPWRITE_MEMBERS_ID = "members";
process.env.NEXT_PUBLIC_APPWRITE_PROJECTS_ID = "projects";
process.env.NEXT_PUBLIC_APPWRITE_TASKS_ID = "tasks";
process.env.NEXT_PUBLIC_APPWRITE_ACTIVITIES_ID = "activities";
process.env.NEXT_PUBLIC_APPWRITE_NOTIFICATIONS_ID = "notifications";
process.env.NEXT_PUBLIC_APPWRITE_COMMENTS_ID = "comments";
process.env.NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID = "dependencies";
process.env.NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID = "projectMembers";
process.env.NEXT_PUBLIC_APPWRITE_IMAGES_BUCKET_ID = "images";
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

// Route Appwrite traffic to the in-memory emulator. Installed here (before
// any test file imports node-appwrite, which captures `fetch` at import time)
// and kept for the whole run; every other host is refused.
import { emulator } from "./emulator-instance";

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init);
  if (new URL(request.url).host === "appwrite.test") {
    return emulator.handle(request);
  }
  if (process.env.ALLOW_REAL_FETCH) return realFetch(input, init);
  throw new Error(`Unexpected network call in test: ${request.url}`);
}) as typeof fetch;
