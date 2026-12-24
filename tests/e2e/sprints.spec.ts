import type { Page } from "@playwright/test";

import { SPRINTS_ON } from "./e2e-env";
import { expect, seedAlice, signIn, test } from "./fixtures";

/** Sprints (on in the default E2E run; see features-off.spec.ts for the other mode). */
test.skip(!SPRINTS_ON, "Sprints are switched off in this run");

const sprintsTab = (page: Page, workspaceId: string, projectId: string) => page.goto(`/workspaces/${workspaceId}/projects/${projectId}?tab=sprints`);
const card = (page: Page, name: string) => page.locator("[data-sprint-id]").filter({ has: page.getByRole("heading", { name, exact: true }) });

test.describe("Sprints", () => {
  test("plan, start and complete a sprint, moving unfinished stories to the next one", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const { workspace, member, project } = await seedAlice(emulator, context);
    const t = (name: string, status: string, weight?: number) =>
      emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name, status, ...(weight ? { weight } : {}) });
    await t("Login page", "DONE", 3);
    await t("Signup form", "TODO", 5);
    await t("Password reset", "IN_PROGRESS");

    await sprintsTab(page, workspace.$id, project.$id);
    await expect(page.getByRole("tab", { name: "Sprints" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("No sprints yet.")).toBeVisible();

    // Create with the keyboard: the name is suggested.
    await page.getByRole("button", { name: "New sprint" }).click();
    const dialog = page.getByRole("dialog", { name: "New sprint" });
    await expect(dialog.getByLabel("Name")).toHaveValue("Sprint 1");
    await dialog.getByLabel("Name").press("Enter");
    await expect(card(page, "Sprint 1")).toHaveAttribute("data-sprint-status", "PLANNED");

    // Add stories.
    await card(page, "Sprint 1").getByRole("button", { name: "Add stories" }).click();
    const add = page.getByRole("dialog", { name: "Add stories to Sprint 1" });
    await add.getByLabel("Signup form").check();
    await add.getByLabel("Password reset").check();
    await expect(add.getByLabel("Login page")).toHaveCount(0); // done stories are not offered
    await add.getByRole("button", { name: "Add 2 stories" }).click();
    await expect(card(page, "Sprint 1").locator("[data-sprint-story]")).toHaveCount(2);
    await expect(card(page, "Sprint 1").locator("[data-sprint-progress]")).toHaveText("0 of 2 stories done · 0 of 5 points · 0%");

    // Start it; a second sprint cannot start while one is active.
    await card(page, "Sprint 1").getByRole("button", { name: "Start sprint" }).click();
    await expect(card(page, "Sprint 1")).toHaveAttribute("data-sprint-status", "ACTIVE");
    await page.getByRole("button", { name: "New sprint" }).click();
    await expect(page.getByRole("dialog", { name: "New sprint" }).getByLabel("Name")).toHaveValue("Sprint 2");
    await page.getByRole("dialog", { name: "New sprint" }).getByRole("button", { name: "Create sprint" }).click();
    await expect(card(page, "Sprint 2").getByRole("button", { name: "Start sprint" })).toBeDisabled();

    // One story gets done, then complete: the other moves to Sprint 2.
    const signup = (await emulator.all("tasks")).find((x) => x.name === "Signup form")!;
    await emulator.update("tasks", signup.$id, { status: "DONE" });
    await page.reload();
    await expect(card(page, "Sprint 1").locator("[data-sprint-progress]")).toHaveText("1 of 2 stories done · 5 of 5 points · 100%");
    await expect(card(page, "Sprint 1").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    await card(page, "Sprint 1").getByRole("button", { name: "Complete sprint" }).click();
    const done = page.getByRole("dialog", { name: "Complete Sprint 1" });
    await expect(done.getByText("1 unfinished story goes to:")).toBeVisible();
    await done.getByLabel("Sprint 2").check();
    await done.getByRole("button", { name: "Complete sprint" }).click();

    await expect(page.getByText("Completed sprints (1)")).toBeVisible();
    await expect(card(page, "Sprint 2").locator("[data-sprint-story]")).toHaveText([/Password reset/]);
    await expect(card(page, "Sprint 2").getByRole("button", { name: "Start sprint" })).toBeEnabled();
    const stories = await emulator.all("tasks");
    expect(stories).toHaveLength(3); // nothing deleted
  });

  test("removing a story or deleting a sprint never deletes stories", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const story = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Keep me" });
    const sprint = await emulator.insert("sprints", { workspaceId: workspace.$id, projectId: project.$id, name: "Old sprint", status: "PLANNED" });
    await emulator.update("tasks", story.$id, { sprintId: sprint.$id });

    await sprintsTab(page, workspace.$id, project.$id);
    await card(page, "Old sprint").getByRole("button", { name: "Remove Keep me from Old sprint" }).click();
    await expect(card(page, "Old sprint").getByText("No stories in this sprint yet.")).toBeVisible();
    await card(page, "Old sprint").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete sprint" }).click();
    await expect(page.getByText("No sprints yet.")).toBeVisible();
    expect((await emulator.all("tasks")).map((x) => x.name)).toEqual(["Keep me"]);
  });

  test("a viewer sees sprints and progress but no planning buttons", async ({ page, context, emulator, browser }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const vic = await emulator.user("Vic");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: vic.$id, role: "VIEWER" });
    const s = await emulator.insert("sprints", { workspaceId: workspace.$id, projectId: project.$id, name: "Sprint 7", status: "ACTIVE" });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "In sprint", status: "TODO" }).then((x) => emulator.update("tasks", x.$id, { sprintId: s.$id }));

    const viewer = await browser.newContext();
    await signIn(viewer, emulator, vic.$id);
    const vpage = await viewer.newPage();
    await sprintsTab(vpage, workspace.$id, project.$id);
    await expect(card(vpage, "Sprint 7").locator("[data-sprint-story]")).toHaveCount(1);
    await expect(vpage.getByRole("button", { name: "New sprint" })).toHaveCount(0);
    await expect(vpage.getByRole("button", { name: /Add stories|Complete sprint|Delete|Remove/ })).toHaveCount(0);
    await viewer.close();
  });

  test("fits a phone and every theme", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const s = await emulator.insert("sprints", { workspaceId: workspace.$id, projectId: project.$id, name: "A sprint with a rather long name to wrap", status: "ACTIVE", startDate: "2027-01-04T00:00:00.000Z", endDate: "2027-01-18T00:00:00.000Z" });
    const x = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "A story with a long title ".repeat(4), weight: 8 });
    await emulator.update("tasks", x.$id, { sprintId: s.$id });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ["original", "sweet-shop", "garden-journal", "scrapbook-archive", "creative-studio"]) {
      await page.evaluate((t) => localStorage.setItem("jm-theme", t), theme).catch(() => {});
      await sprintsTab(page, workspace.$id, project.$id);
      await page.evaluate((t) => localStorage.setItem("jm-theme", t), theme);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(card(page, "A sprint with a rather long name to wrap")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${theme}: page wider than the screen`).toBeLessThanOrEqual(0);
    }
  });
});
