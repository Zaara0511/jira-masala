import { expect, seedAlice, signIn, test } from "./fixtures";

// Home's "today" section. The browser runs in UTC with a fixed clock, so the
// greeting and "this week" are predictable: Tuesday 22 December 2026.
test.use({ timezoneId: "UTC" });
const NOW = "2026-12-22T09:00:00Z";
const due = (key: string) => `${key}T00:00:00.000Z`;

test.describe("Home: today", () => {
  for (const [time, greeting] of [
    ["04:59", "Good evening"],
    ["05:00", "Good morning"],
    ["11:59", "Good morning"],
    ["12:00", "Good afternoon"],
    ["16:59", "Good afternoon"],
    ["17:00", "Good evening"],
  ] as const) {
    test(`greets with "${greeting}" at ${time}`, async ({ page, context, emulator }) => {
      const { workspace } = await seedAlice(emulator, context);
      await page.clock.setFixedTime(new Date(`2026-12-22T${time}:00Z`));
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error" && /hydrat/i.test(m.text())) errors.push(m.text()); });
      await page.goto(`/workspaces/${workspace.$id}`);
      await expect(page.locator("[data-today-greeting]")).toHaveText(`${greeting}, Alice`);
      expect(errors).toEqual([]);
    });
  }

  test("shows this week's progress, one best next task and up to three more", async ({ page, context, emulator }) => {
    const { workspace, member, project, alice } = await seedAlice(emulator, context);
    const t = (name: string, extra: Record<string, unknown>) =>
      emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name, ...extra });
    const overdue = await t("Overdue medium", { dueDate: due("2026-12-20") });
    const tomorrow = await t("Tomorrow high", { dueDate: due("2026-12-23") });
    await t("Done this week", { dueDate: due("2026-12-24"), status: "DONE" });
    await t("Started", { dueDate: due("2026-12-30"), status: "IN_PROGRESS" });
    const blocked = await t("Blocked one", { dueDate: due("2026-12-23") });
    const blocker = await t("Blocker", { dueDate: due("2031-01-01") });
    await emulator.update("tasks", overdue.$id, { priority: "MEDIUM" });
    await emulator.update("tasks", tomorrow.$id, { priority: "HIGH" });
    await emulator.insert("dependencies", {
      workspaceId: workspace.$id, blockerId: blocker.$id, blockedId: blocked.$id,
      blockerProjectId: project.$id, blockedProjectId: project.$id, createdBy: alice.$id,
    });

    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(`/workspaces/${workspace.$id}`);
    const today = page.locator("[data-today]");
    await expect(today.getByText("1 of 3 due this week done")).toBeVisible();
    await expect(today.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");

    const best = today.locator("[data-best-next]");
    await expect(best).toContainText("Overdue medium");
    await expect(best).toContainText("Project A");
    await expect(best.locator("[data-best-reason]")).toHaveText("Overdue by 2 days");
    await expect(best.getByRole("link", { name: "Open Overdue medium" })).toHaveAttribute("href", `/workspaces/${workspace.$id}/tasks/${overdue.$id}`);

    const also = today.getByRole("listitem");
    await expect(also).toHaveCount(3);
    await expect(also.nth(0)).toContainText("Tomorrow high");
    await expect(also.nth(1)).toContainText("Started");
    await expect(also.nth(2)).toContainText("Blocker");
    await expect(today.getByText("Blocked one")).toHaveCount(0);
    await expect(today.getByRole("link", { name: /View all/ })).toHaveAttribute("href", `/workspaces/${workspace.$id}/tasks?assigneeId=${member.$id}`);
  });

  test("says so when everything pending is blocked, and links to those stories", async ({ page, context, emulator }) => {
    const { workspace, member, project, alice } = await seedAlice(emulator, context);
    const bob = await emulator.user("Bob");
    const bobMember = await emulator.insert("members", { workspaceId: workspace.$id, userId: bob.$id, role: "MEMBER" });
    const blocked = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Waiting on Bob" });
    const blocker = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: bobMember.$id, name: "Bob's part" });
    await emulator.insert("dependencies", {
      workspaceId: workspace.$id, blockerId: blocker.$id, blockedId: blocked.$id,
      blockerProjectId: project.$id, blockedProjectId: project.$id, createdBy: alice.$id,
    });
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(`/workspaces/${workspace.$id}`);
    const box = page.locator("[data-today-blocked]");
    await expect(box).toContainText("waiting on other stories");
    await expect(box.getByRole("link", { name: "Waiting on Bob" })).toHaveAttribute("href", `/workspaces/${workspace.$id}/tasks/${blocked.$id}`);
    await expect(page.locator("[data-best-next]")).toHaveCount(0);
  });

  test("shows one friendly line when nothing is pending, and fits a phone", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { workspace } = await seedAlice(emulator, context);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("[data-today-empty]")).toContainText("Nothing on your plate");
    await expect(page.locator("[data-today-progress]")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe("Text stays inside its box", () => {
  test("Kanban cards use short dates and shorten long project names", async ({ page, context, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace, member } = await emulator.workspace("QA Workspace", alice);
    const long = "Quarterly Accessibility and Performance Audit of the Checkout v2";
    const project = await emulator.project(workspace.$id, long);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Soon", dueDate: due("2026-12-24"), weight: 5 });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Next year", dueDate: due("2027-03-02") });
    await signIn(context, emulator, alice.$id);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);

    const soon = page.locator("[data-story-card]", { hasText: "Soon" });
    const date = soon.locator("[data-due]");
    await expect(date).toHaveText(/^Dec 24 · Due soon/);
    await expect(date).toHaveAttribute("title", /December 24th, 2026 · Due soon/);
    await expect(page.locator("[data-story-card]", { hasText: "Next year" }).locator("[data-due]")).toContainText("Mar 2, 2027");

    // Nothing in the card is wider than the card.
    const spill = await soon.evaluate((card) => {
      const box = card.getBoundingClientRect();
      return Array.from(card.querySelectorAll("*")).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1);
      }).length;
    });
    expect(spill).toBe(0);
    await expect(soon.getByTitle(long)).toBeVisible();
  });
});
