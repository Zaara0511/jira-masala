import { E2E_FEATURES } from "./e2e-env";
import { expect, seedAlice, test } from "./fixtures";

/**
 * Optional features switched off (E2E_FEATURES=none): their settings are
 * missing, the emulator has none of their collections or attributes, and the
 * app must look and behave exactly as before. The rest of the suite also runs
 * in this mode.
 */
test.skip(E2E_FEATURES !== "none", "Runs only with E2E_FEATURES=none");

test("no feature tab, no feature requests, and stories work as before", async ({ page, context, emulator }) => {
  const { workspace, member, project } = await seedAlice(emulator, context);
  await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Existing story" });
  const bodies: string[] = [];
  const featureCalls: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/api\/(sprints|epics)/.test(path)) featureCalls.push(path);
    if (path.startsWith("/api/") && r.postData()) bodies.push(r.postData()!);
  });

  await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=sprints`);
  await expect(page.getByRole("tab", { name: "Stories" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Sprints" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Epics" })).toHaveCount(0);
  // An old link with an epic filter: no epic filter is shown and the story list still loads.
  await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=epics&epicId=old&task-view=kanban`);
  await expect(page.getByRole("tab", { name: "Stories" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("[data-story-card]").filter({ hasText: "Existing story" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Filter by epic" })).toHaveCount(0);

  // Create a story through the normal form (as analytics.spec.ts does).
  await page.goto(`/workspaces/${workspace.$id}?create-task=true`);
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Enter story name").fill("Made with features off");
  await dialog.getByRole("button", { name: "Due Date" }).click();
  await page.getByRole("gridcell", { name: "20" }).first().click();
  await dialog.getByRole("combobox").filter({ hasText: "Select status" }).click();
  await page.getByRole("option", { name: "Todo" }).click();
  await dialog.getByRole("combobox").filter({ hasText: "Select project" }).click();
  await page.getByRole("option", { name: "Project A" }).click();
  await dialog.getByRole("combobox").filter({ hasText: "Select assignee" }).click();
  await page.getByRole("option", { name: /Alice/ }).click();
  await dialog.getByRole("button", { name: "Create story" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await emulator.all("tasks")).map((t) => t.name)).toContain("Made with features off");

  expect(featureCalls).toEqual([]);
  expect(bodies.some((b) => /sprintId|epicId/.test(b))).toBe(false);
  expect((await emulator.all("tasks")).every((t) => !("sprintId" in t) && !("epicId" in t))).toBe(true);
});
