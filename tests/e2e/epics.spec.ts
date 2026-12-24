import type { Page } from "@playwright/test";

import { EPICS_ON } from "./e2e-env";
import { expect, seedAlice, signIn, test } from "./fixtures";

/** Epics (on in the default E2E run; features-off.spec.ts covers the other mode). */
test.skip(!EPICS_ON, "Epics are switched off in this run");

const epicsTab = (page: Page, workspaceId: string, projectId: string) => page.goto(`/workspaces/${workspaceId}/projects/${projectId}?tab=epics`);
const card = (page: Page, name: string) => page.locator("[data-epic-id]").filter({ has: page.getByRole("heading", { name, exact: true }) });

test.describe("Epics", () => {
  test("group stories under a coloured epic, follow progress and filter the story list", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const { workspace, member, project } = await seedAlice(emulator, context);
    const t = (name: string, status: string, weight?: number) =>
      emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name, status, ...(weight ? { weight } : {}) });
    await t("Card form", "DONE", 3);
    await t("Apple Pay", "TODO", 5);
    await t("Unrelated chore", "TODO");

    await epicsTab(page, workspace.$id, project.$id);
    await expect(page.getByText("No epics yet.")).toBeVisible();

    // Create with the keyboard: name, then pick a colour with the arrow keys.
    await page.getByRole("button", { name: "New epic" }).click();
    const form = page.getByRole("dialog", { name: "New epic" });
    await form.getByLabel("Name").fill("Checkout");
    await form.getByRole("radio", { name: "Blue" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(form.getByRole("radio", { name: "Green" })).toBeChecked();
    await form.getByRole("button", { name: "Create epic" }).click();
    await expect(card(page, "Checkout")).toHaveAttribute("data-epic-color", "green");

    // Add two stories.
    await card(page, "Checkout").getByRole("button", { name: "Add stories" }).click();
    const add = page.getByRole("dialog", { name: "Add stories to Checkout" });
    await add.getByLabel("Card form").check();
    await add.getByLabel("Apple Pay").check();
    await add.getByRole("button", { name: "Add 2 stories" }).click();
    await expect(card(page, "Checkout").locator("[data-epic-story]")).toHaveCount(2);
    await expect(card(page, "Checkout").locator("[data-epic-progress]")).toHaveText("1 of 2 stories done · 3 of 8 points · 38%");
    await expect(card(page, "Checkout").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "38");

    // Filter: the story list shows only the epic's stories, then "No epic".
    await card(page, "Checkout").getByRole("link", { name: "Show these stories in the list" }).click();
    await expect(page.getByRole("tab", { name: "Stories" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Kanban" }).click();
    const cards = page.locator("[data-story-card]");
    await expect(cards).toHaveCount(2);
    await page.getByRole("combobox", { name: "Filter by epic" }).click();
    await page.getByRole("option", { name: "No epic" }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("Unrelated chore");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards).toHaveCount(3);
  });

  test("recolour, remove a story and delete the epic: stories are never deleted", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const story = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Keep me" });
    const other = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Keep me too" });
    const epic = await emulator.insert("epics", { workspaceId: workspace.$id, projectId: project.$id, name: "Old epic", color: "blue" });
    await emulator.update("tasks", story.$id, { epicId: epic.$id });
    await emulator.update("tasks", other.$id, { epicId: epic.$id });

    await epicsTab(page, workspace.$id, project.$id);
    await card(page, "Old epic").getByRole("button", { name: "Edit Old epic" }).click();
    const form = page.getByRole("dialog", { name: "Edit Old epic" });
    await form.locator('label[title="Pink"]').click(); // the visible swatch
    await expect(form.getByRole("radio", { name: "Pink" })).toBeChecked();
    await form.getByRole("button", { name: "Save epic" }).click();
    await expect(card(page, "Old epic")).toHaveAttribute("data-epic-color", "pink");

    await card(page, "Old epic").getByRole("button", { name: "Remove Keep me from Old epic" }).click();
    await expect(card(page, "Old epic").locator("[data-epic-story]")).toHaveCount(1);
    await card(page, "Old epic").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete epic" }).click();
    await expect(page.getByText("No epics yet.")).toBeVisible();
    const tasks = await emulator.all("tasks");
    expect(tasks.map((x) => x.name).sort()).toEqual(["Keep me", "Keep me too"]);
    expect(tasks.every((x) => !x.epicId)).toBe(true);
  });

  test("a viewer sees epics and progress but cannot change them", async ({ page, context, emulator, browser }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const vic = await emulator.user("Vic");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: vic.$id, role: "VIEWER" });
    const e = await emulator.insert("epics", { workspaceId: workspace.$id, projectId: project.$id, name: "Search", color: "teal" });
    const x = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Search box" });
    await emulator.update("tasks", x.$id, { epicId: e.$id });

    const viewer = await browser.newContext();
    await signIn(viewer, emulator, vic.$id);
    const vpage = await viewer.newPage();
    await epicsTab(vpage, workspace.$id, project.$id);
    await expect(card(vpage, "Search").locator("[data-epic-story]")).toHaveCount(1);
    await expect(vpage.getByRole("button", { name: /New epic|Add stories|Edit|Delete|Remove/ })).toHaveCount(0);
    await viewer.close();
  });

  test("fits a phone in every theme", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const e = await emulator.insert("epics", { workspaceId: workspace.$id, projectId: project.$id, name: "An epic with a fairly long name that must wrap nicely", color: "violet" });
    const x = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "A story with a long title ".repeat(4), weight: 5 });
    await emulator.update("tasks", x.$id, { epicId: e.$id });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ["original", "sweet-shop", "garden-journal", "scrapbook-archive", "creative-studio"]) {
      await epicsTab(page, workspace.$id, project.$id);
      await page.evaluate((th) => localStorage.setItem("jm-theme", th), theme);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(card(page, "An epic with a fairly long name that must wrap nicely")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${theme}: page wider than the screen`).toBeLessThanOrEqual(0);
    }
  });
});
