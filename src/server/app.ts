import { Hono } from "hono";

import auth from "@/features/auth/server/route";
import members from "@/features/members/server/route";
import workspaces from "@/features/workspaces/server/route";
import projects from "@/features/projects/server/route";
import tasks from "@/features/tasks/server/route";
import activities from "@/features/activities/server/route";
import ai from "@/features/ai/server/route";
import notifications from "@/features/notifications/server/route";
import comments from "@/features/comments/server/route";
import search from "@/features/search/server/route";
import insights from "@/features/insights/server/route";
import dependencies from "@/features/dependencies/server/route";
import live from "@/features/live-updates/server/route";
import sprints from "@/features/sprints/server/route";
import epics from "@/features/epics/server/route";

import { handleApiError } from "@/lib/server/errors";

const app = new Hono().basePath("/api");

// Every uncaught error (including Appwrite "document not found") is turned
// into a proper status code here instead of an opaque 500. See BUG-08.
app.onError(handleApiError);
app.notFound((c) => c.json({ error: "Not found" }, 404));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const routes = app
  .route("/auth", auth)
  .route("/members", members)
  .route("/workspaces", workspaces)
  .route("/projects", projects)
  .route("/tasks", tasks)
  .route("/activities", activities)
  .route("/ai", ai)
  .route("/notifications", notifications)
  .route("/comments", comments)
  .route("/search", search)
  .route("/insights", insights)
  .route("/dependencies", dependencies)
  .route("/live", live)
  .route("/sprints", sprints)
  .route("/epics", epics);

export default app;

export type AppType = typeof routes;
