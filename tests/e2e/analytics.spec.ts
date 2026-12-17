import type { Page } from "@playwright/test";

import { expect, seedAlice, test } from "./fixtures";

const cardValue = (page: Page, title: string) =>
  page.getByRole("group", { name: title }).locator("[data-value]");

test.describe("Analytics and health (Phase C)", () => {
  test("BUG-07: Home cards count all stories, not only this month's", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    for (let i = 0; i < 3; i++) {
      await emulator.insert(
        "tasks",
        { workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: `Old ${i}`, status: "TODO", dueDate: "2025-02-01T00:00:00.000Z", position: 1000 },
        "2025-01-15T00:00:00.000Z",
      );
    }
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(cardValue(page, "Total stories")).toHaveText("3");
    await expect(cardValue(page, "Overdue Stories")).toHaveText("3");
    await expect(page.getByText("Stories (3)")).toBeVisible();
  });

  test("BUG-18: creating a story refreshes the Home cards without a reload", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(cardValue(page, "Total stories")).toHaveText("0");

    await page.goto(`/workspaces/${workspace.$id}?create-task=true`);
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("Enter story name").fill("Fresh story");
    await dialog.getByRole("button", { name: "Select date" }).click();
    await page.getByRole("gridcell", { name: "20" }).first().click();
    await dialog.getByRole("combobox").filter({ hasText: "Select status" }).click();
    await page.getByRole("option", { name: "Todo" }).click();
    await dialog.getByRole("combobox").filter({ hasText: "Select project" }).click();
    await page.getByRole("option", { name: "Project A" }).click();
    await dialog.getByRole("combobox").filter({ hasText: "Select assignee" }).click();
    await page.getByRole("option", { name: /Alice/ }).click();
    await dialog.getByRole("button", { name: "Create story" }).click();

    await expect(dialog).toBeHidden();
    await expect(cardValue(page, "Total stories")).toHaveText("1");
    await expect(page.getByText("Stories (1)")).toBeVisible();
  });

  test("BUG-09: an empty project shows an empty state, not 100% / Healthy", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=health`);
    await expect(page.getByText("No stories yet. Health, risks and workload appear once this project has stories.")).toBeVisible();
    await expect(page.getByText("100%")).toHaveCount(0);
    await expect(page.getByText("Nothing pending")).toHaveCount(0);
  });

  test("BUG-10 / BUG-26: health counts match the board and the chart has an axis and threshold", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const base = { workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id };
    for (let i = 0; i < 4; i++) await emulator.task({ ...base, name: `Todo ${i}`, status: "TODO", weight: 2 });
    await emulator.task({ ...base, name: "Review", status: "IN_REVIEW", weight: 2 });

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=health`);
    const metric = (label: string) => page.locator("div.rounded-lg.border", { has: page.getByText(label, { exact: true }) }).locator("p").nth(1);
    await expect(metric("Backlog")).toHaveText("0");
    await expect(metric("To do")).toHaveText("4");
    await expect(metric("In review")).toHaveText("1");

    // The score (~13) is far below 35, but the threshold line is still drawn.
    await expect(page.locator(".recharts-reference-line")).toHaveCount(1);
    await expect(page.locator(".recharts-xAxis .recharts-cartesian-axis-tick").first()).toBeVisible();
    await expect(page.getByText("Workload score", { exact: true })).toBeVisible();
  });

  test("BUG-24: the create dialog has one close button and preselects the project", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}`);
    await page.getByRole("button", { name: "New" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Close" })).toHaveCount(1);
    await expect(dialog.getByRole("combobox").filter({ hasText: "Project A" })).toBeVisible();
  });
});
