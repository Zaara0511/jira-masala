import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";

import { sessionMiddleware } from "@/lib/session-middleware";

import { computeChangeTokens } from "./change-token";

/** GET /api/live?workspaceId=… → { data: { data, inbox } }: see change-token.ts. */
const app = new Hono().get(
  "/",
  sessionMiddleware,
  zValidator("query", z.object({ workspaceId: z.string().trim().min(1).max(36) })),
  async (c) => {
    const user = c.get("user");
    const databases = c.get("databases");
    const { workspaceId } = c.req.valid("query");
    const tokens = await computeChangeTokens(databases, workspaceId, user.$id);
    c.header("Cache-Control", "no-store");
    return c.json({ data: tokens });
  },
);

export default app;
