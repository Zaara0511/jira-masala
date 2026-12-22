import { expect, seedAlice, test } from "./fixtures";

// Regression tests for docs/qa-bugs-plan.md. Each one failed before its fix.

test.describe("QA bugs", () => {
  test("1. the blocked count ignores linked stories from other projects", async ({ page, context, emulator }) => {
    const { workspace, project, member, alice } = await seedAlice(emulator, context);
    const other = await emulator.project(workspace.$id, "Project B");
    const t = (projectId: string, name: string) =>
      emulator.task({ workspaceId: workspace.$id, projectId, assigneeId: member.$id, name });
    const a1 = await t(project.$id, "A1 waits");
    const a2 = await t(project.$id, "A2 blocker");
    const b1 = await t(other.$id, "B1 waits on A1");
    const link = (blocker: { $id: string; projectId?: unknown }, blocked: { $id: string; projectId?: unknown }) =>
      emulator.insert("dependencies", {
        workspaceId: workspace.$id, blockerId: blocker.$id, blockedId: blocked.$id,
        blockerProjectId: String(blocker.projectId), blockedProjectId: String(blocked.projectId), createdBy: alice.$id,
      });
    await link(a2, a1); // A1 is blocked (this project)
    await link(a1, b1); // B1 is blocked too, but it belongs to Project B

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}`);
    await expect(page.getByRole("button", { name: /^Blocked\s*\d+$/ })).toHaveText(/^Blocked\s*1$/);

    await page.getByRole("tab", { name: "Dependencies" }).click();
    const map = page.getByRole("region", { name: "Dependency map" });
    await expect(map.getByText("1 blocked")).toBeVisible();
    await expect(map.getByText("B1 waits on A1")).toBeVisible(); // still drawn in the map
  });
});
