import { expect, seedAlice, signIn, test } from "./fixtures";

/** Original's dark mode, switched on through the theme picker (the account menu's one theme control). */
async function chooseDarkMode(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: /Themes/ }).click();
  await page.getByRole("dialog", { name: "Themes" }).getByRole("group", { name: "Light or dark" }).getByText("Dark", { exact: true }).click();
  await page.keyboard.press("Escape");
}


const day = (offset: number) => `${new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`;

test.describe("Story dependencies, end to end", () => {
  test("link, see blocked status everywhere, finish the blocker, see it unblock", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const base = { workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id };
    const auth = await emulator.task({ ...base, name: "Authentication API", status: "IN_PROGRESS", dueDate: day(3) });
    const login = await emulator.task({ ...base, name: "User Login", status: "TODO", dueDate: day(6) });

    // 1. Make "User Login" depend on "Authentication API".
    await page.goto(`/workspaces/${workspace.$id}/tasks/${login.$id}`);
    const deps = page.getByRole("region", { name: "Dependencies" });
    await expect(deps.getByRole("status")).toHaveText("Not blocked");
    await deps.getByRole("button", { name: "Add blocker" }).click();
    await page.getByRole("combobox", { name: "Add blocker: search stories" }).fill("Authentication");
    await page.getByRole("option", { name: /Authentication API/ }).click();

    // 2. Blocked status on the story, with a link to the blocker.
    await expect(deps.getByRole("status")).toHaveText("Blocked: waiting on 1 unfinished story");
    await expect(deps.getByRole("link", { name: "Authentication API" })).toBeVisible();

    // ...on the Kanban card and in the table.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    const card = page.locator("[data-rfd-draggable-id]").filter({ hasText: "User Login" });
    await expect(card.getByTitle("Blocked by 1 unfinished story")).toBeVisible();
    await expect(page.locator("[data-rfd-draggable-id]").filter({ hasText: "Authentication API" }).getByText("Blocks 1")).toBeVisible();

    // ...in the Bottleneck Finder, with the real stories as evidence.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=health`);
    const risks = page.getByRole("region", { name: "Risks and bottlenecks" });
    await expect(risks.getByText("1 story is blocked by unfinished work", { exact: true })).toBeVisible();
    await expect(risks.getByText('"User Login" waits on "Authentication API".')).toBeVisible();

    // ...and on the dependency map.
    await page.getByRole("tab", { name: "Dependencies" }).click();
    const map = page.getByRole("region", { name: "Dependency map" });
    await expect(map.getByText("2 linked stories, 1 link, 1 blocked.")).toBeVisible();
    await expect(map.getByRole("listitem").filter({ hasText: "Step 2" }).getByRole("link", { name: "User Login" })).toBeVisible();

    // 3. Change Impact: reassigning the blocker shows who waits on it.
    const ben = await emulator.user("Ben");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: ben.$id, role: "MEMBER" });
    await page.goto(`/workspaces/${workspace.$id}/tasks/${auth.$id}`);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox").filter({ hasText: "Alice" }).click();
    await page.getByRole("option", { name: /Ben/ }).click();
    const impact = dialog.getByRole("region", { name: "Impact of this change" });
    await expect(impact.getByText("1 story waits on this one; the new assignee becomes their blocker.")).toBeVisible();
    await expect(impact.getByText("Waiting on this story directly")).toBeVisible();
    await page.keyboard.press("Escape");

    // 4. Finish the blocker; the dependent becomes unblocked.
    const done = await page.request.patch(`/api/tasks/${auth.$id}`, { data: { status: "DONE" } });
    expect(done.ok()).toBe(true);
    await page.goto(`/workspaces/${workspace.$id}/tasks/${login.$id}`);
    await expect(page.getByRole("region", { name: "Dependencies" }).getByRole("status")).toHaveText("Not blocked: every blocker is finished");

    // 5. The Bottleneck Finder now reports the unblocked-but-idle story instead.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=health`);
    const after = page.getByRole("region", { name: "Risks and bottlenecks" });
    await expect(after.getByText("1 story is blocked by unfinished work", { exact: true })).toHaveCount(0);
    await expect(after.getByText("1 story is unblocked but not started", { exact: true })).toBeVisible();
  });

  test("a circular dependency is refused with an explanation, and a link can be removed", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const base = { workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id };
    const a = await emulator.task({ ...base, name: "Schema" });
    const b = await emulator.task({ ...base, name: "Migrations" });
    const c = await emulator.task({ ...base, name: "Seed data" });
    // Schema → Migrations → Seed data
    expect((await page.request.post("/api/dependencies", { data: { blockerId: a.$id, blockedId: b.$id } })).ok()).toBe(true);
    expect((await page.request.post("/api/dependencies", { data: { blockerId: b.$id, blockedId: c.$id } })).ok()).toBe(true);

    await page.goto(`/workspaces/${workspace.$id}/tasks/${a.$id}`);
    const deps = page.getByRole("region", { name: "Dependencies" });
    // Directly linked stories are not offered again (Migrations is hidden).
    await deps.getByRole("button", { name: "Add blocker" }).click();
    await page.getByRole("combobox", { name: "Add blocker: search stories" }).fill("Seed");
    await page.getByRole("option", { name: /Seed data/ }).click();
    // Schema waiting on Seed data would close the loop: refused, with the path.
    await expect(page.getByText(/That would create a loop: "Schema" blocks "Migrations" blocks "Seed data"/)).toBeVisible();
    expect(await emulator.all("dependencies")).toHaveLength(2);

    await deps.getByRole("button", { name: "Remove: Migrations no longer waits on Schema" }).click();
    await expect(deps.getByRole("status")).toHaveText("Not blocked");
    await expect.poll(async () => (await emulator.all("dependencies")).length).toBe(1);
  });

  test("a new story can be created already blocked by another", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Design system" });

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?create-task=true`);
    const dialog = page.getByRole("dialog", { name: "Create a story" });
    await dialog.getByPlaceholder("Enter story name").fill("Settings page");
    await dialog.getByRole("button", { name: "Select date" }).click();
    await page.getByRole("gridcell").filter({ hasText: /^\d+$/ }).last().click();
    await dialog.getByRole("combobox").filter({ hasText: "Select status" }).click();
    await page.getByRole("option", { name: "Todo" }).click();
    await dialog.getByRole("combobox").filter({ hasText: "Select assignee" }).click();
    await page.getByRole("option", { name: /Alice/ }).click();
    await dialog.getByRole("button", { name: "Add blocker" }).click();
    await page.getByRole("combobox", { name: "Add blocker: search stories" }).fill("Design");
    await page.getByRole("option", { name: /Design system/ }).click();
    await expect(dialog.getByRole("list", { name: "Blocked by" }).getByText("Design system")).toBeVisible();
    await dialog.getByRole("button", { name: "Create story" }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await emulator.all("dependencies")).length).toBe(1);
    const story = (await emulator.all("tasks")).find((t) => t.name === "Settings page")!;
    expect((await emulator.all("dependencies"))[0]).toMatchObject({ blockedId: story.$id });
  });

  test("another workspace's member cannot create links (403)", async ({ page, emulator }) => {
    const owner = await emulator.user("Owner");
    const { workspace, member } = await emulator.workspace("Private", owner);
    const project = await emulator.project(workspace.$id, "P");
    const t1 = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "One" });
    const t2 = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Two" });
    const stranger = await emulator.user("Stranger");
    await signIn(page.context(), emulator, stranger.$id);
    const res = await page.request.post("/api/dependencies", { data: { blockerId: t1.$id, blockedId: t2.$id } });
    expect(res.status()).toBe(403);
  });
});

test.describe("Priority and estimate", () => {
  test("priority and estimate are separate fields, and an 8-point story is shown as 8 points", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const big = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Big story", weight: 8 });

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    const row = page.getByRole("row", { name: /Big story/ });
    await expect(row.getByText("8 pts")).toBeVisible();
    await expect(row.getByText("No priority")).toBeVisible();
    await expect(page.getByText("Unweighted")).toHaveCount(0);

    // Edit: set a priority without touching the estimate.
    await page.goto(`/workspaces/${workspace.$id}/tasks/${big.$id}`);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Priority").click();
    await page.getByRole("option", { name: /^High/ }).click();
    await dialog.getByRole("button", { name: /Save changes/i }).click();
    await expect(dialog).toBeHidden();
    const saved = (await emulator.all("tasks")).find((t) => t.$id === big.$id)!;
    expect(saved).toMatchObject({ priority: "HIGH", weight: 8 });

    // Filter by priority.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table&priority=HIGH`);
    await expect(page.getByRole("row", { name: /Big story/ })).toBeVisible();
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table&priority=LOW`);
    await expect(page.getByText("No stories match these filters.")).toBeVisible();
  });

  test("a finished story is never shown as overdue", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Shipped", status: "DONE", dueDate: day(-10) });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Late", status: "TODO", dueDate: day(-10) });

    await page.goto(`/workspaces/${workspace.$id}`);
    const shipped = page.getByRole("listitem").filter({ hasText: "Shipped" });
    await expect(shipped.getByText("Done", { exact: true })).toBeVisible();
    await expect(shipped.getByText(/Overdue/)).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Late" }).getByText(/Overdue/)).toBeVisible();

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(page.getByRole("row", { name: /Shipped/ }).getByText(/Overdue/)).toHaveCount(0);
    await expect(page.getByRole("row", { name: /Late/ }).getByText(/Overdue/)).toBeVisible();
  });
});

test.describe("Stories table pagination", () => {
  test("pages on the server, keeps page and sort in the URL, and resets on filter change", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    for (let i = 0; i < 30; i++) {
      await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: `Story ${String(i).padStart(2, "0")}`, status: i < 5 ? "DONE" : "TODO" });
    }
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(page.getByText("Showing 1–25 of 30")).toBeVisible();
    await expect(page.getByText("Page 1 of 2")).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Showing 26–30 of 30")).toBeVisible();
    await expect(page).toHaveURL(/page=2/);

    await page.getByRole("button", { name: /^Sort by Story Name/ }).click();
    await expect(page).toHaveURL(/sort=name/);
    await expect(page.getByText("Showing 1–25 of 30")).toBeVisible();
    const first = page.getByRole("row").nth(1);
    await expect(first).toContainText("Story 00");

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table&page=2&status=DONE`);
    await expect(page.getByText("Showing 1–5 of 5")).toBeVisible();
  });
});

test.describe("Project page and branding", () => {
  test("the project page leads with a summary and tabs instead of a long scroll", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Late one", dueDate: day(-2) });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}`);
    const summary = page.getByRole("group", { name: "Project summary" });
    await expect(summary).toContainText("Overdue 1");
    await expect(page.getByRole("tab", { name: "Stories", selected: true })).toBeVisible();
    // The board is on the first screen, not below 4,000 px of panels.
    const tableTop = await page.getByRole("tab", { name: "Table" }).boundingBox();
    expect(tableTop!.y).toBeLessThan(500);
    // Health risks are not listed twice.
    await summary.getByRole("button", { name: /Health/ }).click();
    await expect(page).toHaveURL(/tab=health/);
    await expect(page.getByText("Top Risks")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Risks and bottlenecks" })).toBeVisible();
  });

  test("the logo wordmark stays visible in dark mode", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    const logo = page.getByRole("img", { name: "Jira-Masala" }).first();
    const colour = () => logo.evaluate((el) => getComputedStyle(el).color);
    expect(await colour()).toBe("rgb(15, 23, 42)");
    await chooseDarkMode(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await colour()).toBe("rgb(248, 250, 252)");
  });

  test("mobile: the project tabs and summary fit a phone", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=dependencies`);
    await expect(page.getByRole("region", { name: "Dependency map" }).getByText("No dependencies yet")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
