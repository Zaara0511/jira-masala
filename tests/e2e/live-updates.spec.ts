import type { BrowserContext, Page } from "@playwright/test";

import { APP_URL } from "./e2e-env";
import { expect, seedAlice, signIn, test, type Emulator } from "./fixtures";

/**
 * Live updates: a teammate's changes appear without a refresh. The page
 * checks a small "has anything changed?" endpoint about every 30 s (±10%)
 * while the tab is visible; the fake clock skips the wait (34 s > 33 s).
 */

async function world(emulator: Emulator, context: BrowserContext, browserNewContext: () => Promise<BrowserContext>) {
  const seeded = await seedAlice(emulator, context);
  const mia = await emulator.user("Mia");
  const miaM = await emulator.insert("members", { workspaceId: seeded.workspace.$id, userId: mia.$id, role: "MEMBER" });
  const miaContext = await browserNewContext();
  await signIn(miaContext, emulator, mia.$id);
  const story = (name: string) =>
    miaContext.request.post(`${APP_URL}/api/tasks`, {
      data: { workspaceId: seeded.workspace.$id, projectId: seeded.project.$id, assigneeId: miaM.$id, name, status: "TODO", dueDate: "2031-01-01" },
    });
  return { ...seeded, mia, miaM, miaContext, story };
}

/** Open a page and wait until the first check (the baseline) has answered. */
async function gotoWithBaseline(page: Page, url: string) {
  const first = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/live");
  await page.goto(url);
  await first;
  await page.waitForTimeout(200);
}

const todoColumn = (page: Page) => page.locator("[data-rfd-droppable-id=TODO]");
const liveChecks = (page: Page) => {
  const urls: string[] = [];
  // Counted when the answer arrives: the next check is scheduled only after that.
  page.on("response", (r) => {
    if (new URL(r.url()).pathname === "/api/live") urls.push(r.url());
  });
  return urls;
};

test.describe("Live updates", () => {
  test("a teammate's new story appears on the board without a refresh", async ({ page, context, emulator, browser }) => {
    const w = await world(emulator, context, () => browser.newContext());
    await page.clock.install();
    await gotoWithBaseline(page, `/workspaces/${w.workspace.$id}/projects/${w.project.$id}?task-view=kanban`);
    await expect(todoColumn(page)).toBeVisible();
    await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));

    expect((await w.story("Added by Mia")).ok()).toBe(true);
    await expect(todoColumn(page).getByText("Added by Mia")).toHaveCount(0);

    await page.clock.fastForward("00:34");
    await expect(todoColumn(page).getByText("Added by Mia")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
    await w.miaContext.close();
  });

  test("an open form is never interrupted; the board catches up when it closes", async ({ page, context, emulator, browser }) => {
    const w = await world(emulator, context, () => browser.newContext());
    await page.clock.install();
    await gotoWithBaseline(page, `/workspaces/${w.workspace.$id}/projects/${w.project.$id}?task-view=kanban`);
    await expect(todoColumn(page)).toBeVisible();

    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: /^Story Name/ });
    await name.fill("Half-typed title");

    expect((await w.story("Mia's story while I type")).ok()).toBe(true);
    await page.clock.fastForward("00:34");
    await page.clock.fastForward("00:34");
    await expect(dialog).toBeVisible();
    await expect(name).toHaveValue("Half-typed title");
    await expect(todoColumn(page).getByText("Mia's story while I type")).toHaveCount(0);

    await page.keyboard.press("Escape");
    // The existing "Discard this story?" check: still nothing lost without consent.
    const confirm = page.getByRole("dialog", { name: "Discard this story?" });
    await confirm.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.clock.fastForward("00:02");
    await expect(todoColumn(page).getByText("Mia's story while I type")).toBeVisible();
    await w.miaContext.close();
  });

  test("a keyboard drag in progress is not interrupted by a teammate's change", async ({ page, context, emulator, browser }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const w = await world(emulator, context, () => browser.newContext());
    await emulator.task({ workspaceId: w.workspace.$id, projectId: w.project.$id, assigneeId: w.member.$id, name: "Mine to move", status: "TODO", position: 1000 });
    await page.clock.install();
    await gotoWithBaseline(page, `/workspaces/${w.workspace.$id}/projects/${w.project.$id}?task-view=kanban`);
    await todoColumn(page).locator("[data-rfd-drag-handle-draggable-id]").filter({ hasText: "Mine to move" }).focus();
    await page.keyboard.press("Space");

    expect((await w.story("Arrives mid-drag")).ok()).toBe(true);
    await page.clock.fastForward("00:34");
    await expect(todoColumn(page).getByText("Arrives mid-drag")).toHaveCount(0);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect.poll(async () => (await emulator.all("tasks")).find((t) => t.name === "Mine to move")?.status).toBe("IN_PROGRESS");
    await page.clock.fastForward("00:34");
    await expect(todoColumn(page).getByText("Arrives mid-drag")).toBeVisible();
    await expect(page.locator("[data-rfd-droppable-id=IN_PROGRESS]").getByText("Mine to move")).toBeVisible();
    await w.miaContext.close();
  });

  test("checks only while the tab is visible, and slows down when idle", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    const checks = liveChecks(page);
    await page.clock.install();
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect.poll(() => checks.length).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(200);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const hiddenStart = checks.length;
    await page.clock.fastForward("10:00");
    await page.waitForTimeout(300);
    expect(checks.length).toBe(hiddenStart);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => checks.length).toBe(hiddenStart + 1);

    // No input for 30+ minutes: at most one check per ~5 minutes.
    await page.clock.fastForward("35:00");
    await page.waitForTimeout(300);
    const idleStart = checks.length;
    await page.clock.fastForward("10:00");
    await page.waitForTimeout(300);
    expect(checks.length - idleStart).toBeLessThanOrEqual(3);
    expect(checks.every((u) => new URL(u).searchParams.get("workspaceId") === workspace.$id)).toBe(true);
  });

  test("stops checking after signing out", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    const checks = liveChecks(page);
    await page.clock.install();
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect.poll(() => checks.length).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(200);
    await context.clearCookies(); // the session ends (e.g. signed out in another tab)
    await page.clock.fastForward("00:34");
    await expect.poll(() => checks.length).toBeGreaterThanOrEqual(2); // this one gets 401
    const after401 = checks.length;
    await page.clock.fastForward("10:00");
    await page.waitForTimeout(300);
    expect(checks.length).toBe(after401);
  });
});
