import fs from "node:fs";
import path from "node:path";

import { expect, seedAlice, signIn, test } from "./fixtures";
import { e2eEnv } from "./e2e-env";

// F2: data access uses the server API key. These checks run against the
// production build and the emulator, which refuses a user's own session for
// database and file calls (as Appwrite does once "All users" is removed).

const KEY = e2eEnv.NEXT_APPWRITE_KEY;

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesUnder(p) : [p];
  });
}

test.describe("Server-side data access", () => {
  test("the API key is not in any browser bundle or page the browser receives", async ({ page, context, emulator }) => {
    const staticFiles = filesUnder(path.join(process.cwd(), e2eEnv.NEXT_DIST_DIR, "static"));
    expect(staticFiles.length).toBeGreaterThan(0);
    for (const file of staticFiles) {
      const text = fs.readFileSync(file, "utf8");
      expect(text.includes(KEY), file).toBe(false);
      expect(text.includes("NEXT_APPWRITE_KEY"), file).toBe(false);
    }

    const leaks: string[] = [];
    page.on("response", async (res) => {
      const type = res.headers()["content-type"] ?? "";
      if (!/javascript|html|json|text/.test(type)) return;
      const body = await res.text().catch(() => "");
      if (body.includes(KEY)) leaks.push(res.url());
    });
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    await page.goto(`/workspaces/${workspace.$id}/settings`);
    await expect(page.getByText("Appearance", { exact: true })).toBeVisible();
    expect(leaks).toEqual([]);
  });

  test("the app works end to end while the emulator refuses user sessions for data", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Visible through the server" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(page.getByRole("link", { name: "Visible through the server" })).toBeVisible();
  });

  test("an outsider and a removed member see none of the workspace's data", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Members only story" });

    const outsider = await emulator.user("Otto");
    await context.clearCookies();
    await signIn(context, emulator, outsider.$id);
    for (const url of [`/workspaces/${workspace.$id}`, `/workspaces/${workspace.$id}/projects/${project.$id}`, `/workspaces/${workspace.$id}/tasks`]) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Members only story")).toHaveCount(0);
      await expect(page.getByText("QA Workspace")).toHaveCount(0);
    }
    const api = await page.request.get(`/api/tasks?workspaceId=${workspace.$id}`);
    expect(api.status()).toBe(403);

    const removed = await emulator.user("Remy");
    const removedMember = await emulator.insert("members", { workspaceId: workspace.$id, userId: removed.$id, role: "MEMBER" });
    await context.clearCookies();
    await signIn(context, emulator, removed.$id);
    expect((await page.request.get(`/api/tasks?workspaceId=${workspace.$id}`)).status()).toBe(200);
    await emulator.update("members", removedMember.$id, { workspaceId: "gone" }); // removed from this workspace
    expect((await page.request.get(`/api/tasks?workspaceId=${workspace.$id}`)).status()).toBe(403);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Members only story")).toHaveCount(0);
  });

  test("a member without access to a private project cannot open it or its stories", async ({ page, context, emulator }) => {
    const { workspace, member } = await seedAlice(emulator, context);
    const secret = await emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret plans", imageUrl: "", isPrivate: true });
    const story = await emulator.task({ workspaceId: workspace.$id, projectId: secret.$id, assigneeId: member.$id, name: "Hidden roadmap" });

    const mia = await emulator.user("Mia");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: mia.$id, role: "MEMBER" });
    await context.clearCookies();
    await signIn(context, emulator, mia.$id);

    expect((await page.request.get(`/api/projects/${secret.$id}`)).status()).toBe(404);
    expect((await page.request.get(`/api/tasks/${story.$id}`)).status()).toBe(404);
    await page.goto(`/workspaces/${workspace.$id}/tasks?task-view=table`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Hidden roadmap")).toHaveCount(0);
    await expect(page.getByRole("complementary").getByText("Secret plans")).toHaveCount(0);
  });
});
