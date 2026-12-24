import { expect, seedAlice, signIn, test } from "./fixtures";

// Regression tests for the numbered QA bugs (browser side). Each one failed
// before its fix; the test names describe the expected behaviour.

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

  test("2. the calendar opens on the current month and keeps the viewed month when filters change", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Far away", dueDate: "2027-03-10T00:00:00.000Z" });
    await page.clock.setFixedTime(new Date("2026-12-22T09:00:00+05:30"));
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=calendar`);
    await expect(page.getByText("December 2026", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page.getByText("January 2027", { exact: true })).toBeVisible();
    await page.getByRole("combobox").filter({ hasText: "All statuses" }).click();
    await page.getByRole("option", { name: "Todo" }).click();
    await expect(page).toHaveURL(/status=TODO/);
    await expect(page.getByText("January 2027", { exact: true })).toBeVisible();
  });

  test("4. moving a card with a filter on keeps a sensible order with no repeated positions", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, project, member } = await seedAlice(emulator, context);
    const mia = await emulator.user("Mia");
    const miaM = await emulator.insert("members", { workspaceId: workspace.$id, userId: mia.$id, role: "MEMBER" });
    const t = (name: string, assigneeId: string, position: number) =>
      emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId, name, status: "TODO", position });
    await t("A mia", miaM.$id, 1000);
    await t("B alice", member.$id, 2000);
    await t("C mia", miaM.$id, 3000);
    await t("D alice", member.$id, 4000);

    // Filter to Mia's cards (A, C) and move C above A with the keyboard.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban&assigneeId=${miaM.$id}`);
    const todo = page.locator("[data-rfd-droppable-id=TODO]");
    await expect(todo.locator("[data-rfd-draggable-id]")).toHaveCount(2);
    await todo.locator("[data-rfd-drag-handle-draggable-id]").filter({ hasText: "C mia" }).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space");

    // Wait for the save (C's position changes), then check that no position repeats.
    const todoTasks = async () => (await emulator.all("tasks")).filter((x) => x.status === "TODO");
    await expect.poll(async () => (await todoTasks()).find((x) => x.name === "C mia")?.position).not.toBe(3000);
    const positions = (await todoTasks()).map((x) => Number(x.position));
    expect(new Set(positions).size, `positions ${positions.join(", ")}`).toBe(4);

    // Clear the filter and refresh: C, A, B, D.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    await page.reload();
    await expect(todo.locator("[data-story-card] p.text-sm")).toHaveText(["C mia", "A mia", "B alice", "D alice"]);
  });

  test("5. a move that fails to save puts the card back and says so", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, project, member } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Stay put", status: "TODO" });
    await page.route("**/api/tasks/*/move", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Server unavailable" }) }));
    await page.route("**/api/tasks/bulk-update", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Server unavailable" }) }));

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    await page.locator("[data-rfd-drag-handle-draggable-id]").filter({ hasText: "Stay put" }).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");

    await expect(page.getByText(/The card was put back/)).toBeVisible();
    await expect(page.locator("[data-rfd-droppable-id=TODO]").getByText("Stay put")).toBeVisible();
    await expect(page.locator("[data-rfd-droppable-id=IN_PROGRESS]").getByText("Stay put")).toHaveCount(0);
    expect((await emulator.all("tasks")).find((x) => x.name === "Stay put")?.status).toBe("TODO");
  });

  test("6. My Stories shows only my stories by default, with a clear Everyone choice", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const mia = await emulator.user("Mia");
    const miaM = await emulator.insert("members", { workspaceId: workspace.$id, userId: mia.$id, role: "MEMBER" });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Alice's story" });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: miaM.$id, name: "Mia's story" });
    const table = page.getByRole("table");

    // From the sidebar: only Alice's stories, and the filter says so.
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("complementary").getByRole("link", { name: "My Stories" }).click();
    await page.waitForURL(/\/tasks/);
    await expect(table.getByText("Alice's story")).toBeVisible();
    await expect(table.getByText("Mia's story")).toHaveCount(0);
    const assignee = page.getByRole("combobox", { name: "Filter by assignee" });
    await expect(assignee).toContainText("Alice (you)");

    // Everyone: both, kept on refresh; Back returns to mine.
    await assignee.click();
    await page.getByRole("option", { name: "Everyone" }).click();
    await expect(page).toHaveURL(/assigneeId=all/);
    await expect(table.getByText("Mia's story")).toBeVisible();
    await page.reload();
    await expect(table.getByText("Mia's story")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Filter by assignee" })).toContainText("Everyone");
    await page.goBack();
    await expect(table.getByText("Mia's story")).toHaveCount(0);
    await expect(table.getByText("Alice's story")).toBeVisible();

    // A shared link to Mia's stories shows Mia's stories.
    await page.goto(`/workspaces/${workspace.$id}/tasks?assigneeId=${miaM.$id}`);
    await expect(table.getByText("Mia's story")).toBeVisible();
    await expect(table.getByText("Alice's story")).toHaveCount(0);

    // Home "View all" opens my stories.
    await page.goto(`/workspaces/${workspace.$id}`);
    // The card re-renders as its data loads; a click that lands mid-render
    // can be lost (seen 1 run in 5), so click until the page changes.
    const viewAll = page.locator("[data-today]").getByRole("link", { name: /View all/ });
    await expect(async () => {
      await viewAll.click({ timeout: 2_000 });
      await page.waitForURL(/\/tasks\?assigneeId=/, { timeout: 2_000 });
    }).toPass({ timeout: 10_000 });
    await expect(table.getByText("Alice's story")).toBeVisible();
    await expect(table.getByText("Mia's story")).toHaveCount(0);

    // Mia sees only hers by default.
    await context.clearCookies();
    await signIn(context, emulator, mia.$id);
    await page.goto(`/workspaces/${workspace.$id}/tasks`);
    await expect(table.getByText("Mia's story")).toBeVisible();
    await expect(table.getByText("Alice's story")).toHaveCount(0);
  });

  test("8. a column's + opens the form with that status; New does not reuse it", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);

    await page.locator("[data-kanban-column=IN_REVIEW]").getByRole("button", { name: /New story/ }).click();
    const dialog = page.getByRole("dialog", { name: "Create a story" });
    await expect(dialog.getByRole("combobox").filter({ hasText: "In Review" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect(dialog.getByRole("combobox").filter({ hasText: "Select status" })).toBeVisible();
    await expect(dialog.getByRole("combobox").filter({ hasText: "In Review" })).toHaveCount(0);
  });

  test("9. the date picker closes after choosing, returns focus, and the due date filter can be cleared (keyboard only)", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/tasks?task-view=table`);
    const dateButton = page.getByRole("button", { name: /Due date/ });
    await dateButton.focus();
    await page.keyboard.press("Enter");
    const calendar = page.getByRole("dialog");
    await expect(calendar.getByRole("grid")).toBeVisible();
    await page.keyboard.press("Enter"); // the focused day (today)
    await expect(calendar).toHaveCount(0);
    await expect(page).toHaveURL(/dueDate=/);
    const focused = page.locator(":focus");
    await expect(focused).toHaveAttribute("aria-haspopup", "dialog");
    await expect(focused).not.toContainText("Due date");

    const clear = page.getByRole("button", { name: "Clear due date filter" });
    await expect(clear).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(clear).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/dueDate=/);
    await expect(clear).toHaveCount(0);
    await expect(page.locator(":focus")).toContainText("Due date");
  });

  test("10. Clear filters resets every filter visibly; statuses are listed in workflow order (keyboard only)", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(0);

    const statusFilter = page.getByRole("combobox").filter({ hasText: "All statuses" }).first();
    await statusFilter.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option")).toHaveText(["All statuses", "Backlog", "Todo", "In Progress", "In Review", "Done"]);
    await expect(page.getByRole("option", { name: "All statuses" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Backlog" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Todo" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/status=TODO/);
    await expect(page.getByRole("combobox").filter({ hasText: "Todo" })).toBeVisible();

    const clear = page.getByRole("button", { name: "Clear filters" });
    await expect(clear).toBeVisible();
    await clear.focus();
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/status=/);
    await expect(page.getByRole("combobox").filter({ hasText: "All statuses" })).toBeVisible();
    await expect(clear).toHaveCount(0);

    // A filter from a shared link shows in its control too.
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table&status=IN_REVIEW`);
    await expect(page.getByRole("combobox").filter({ hasText: "In Review" })).toBeVisible();
  });

  test("11. mentions work from the keyboard and tell screen readers what is active", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const alan = await emulator.user("Alan");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: alan.$id, role: "MEMBER" });
    const story = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Discuss" });
    await page.goto(`/workspaces/${workspace.$id}/tasks/${story.$id}`);

    const box = page.getByPlaceholder(/use @ to mention/);
    await box.focus();
    await page.keyboard.type("Hi @Al");
    const list = page.getByRole("listbox", { name: "Mention a member" });
    await expect(list.getByRole("option")).toHaveCount(2);
    await expect(box).toHaveAttribute("aria-expanded", "true");
    const first = list.getByRole("option").nth(0);
    const second = list.getByRole("option").nth(1);
    await expect(first).toHaveAttribute("aria-selected", "true");
    await expect(box).toHaveAttribute("aria-activedescendant", (await first.getAttribute("id"))!);

    await page.keyboard.press("ArrowDown");
    await expect(second).toHaveAttribute("aria-selected", "true");
    await expect(first).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp"); // wraps to the last
    await expect(second).toHaveAttribute("aria-selected", "true");
    const chosen = (await second.textContent())!.replace(/^\w/, "").trim();
    await page.keyboard.press("Enter");
    await expect(list).toHaveCount(0);
    await expect(box).toHaveValue(`Hi @${chosen} `);
    await expect(box).toBeFocused();

    // Escape closes; Enter then adds a new line; Tab selects.
    await page.keyboard.type("and @A");
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(box).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue(new RegExp(`and @A\n$`));
    await page.keyboard.type("@Ala");
    await page.keyboard.press("Tab");
    await expect(box).toHaveValue(/@Alan $/);
  });

  test("12. the story form has no controlled/uncontrolled warnings and still shows required errors", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    const problems: string[] = [];
    page.on("console", (m) => { if (/uncontrolled|controlled input/i.test(m.text())) problems.push(m.text()); });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Create a story" });
    await dialog.getByRole("button", { name: "Create story" }).click();
    await expect(dialog.getByText("Required").first()).toBeVisible();

    await dialog.getByLabel("Story Name").fill("Typed name");
    await dialog.getByRole("combobox").filter({ hasText: "Select status" }).click();
    await page.getByRole("option", { name: "Todo" }).click();
    await expect(dialog.getByRole("combobox").filter({ hasText: "Todo" })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("13. auto-fill explains when there is no usable story or it fails, and keeps what was typed", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Create a story" });
    const idea = dialog.getByRole("textbox", { name: "Story idea" });
    const run = dialog.getByRole("button", { name: /^(Auto-fill|Try again)$/ });
    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("My own title");

    // The scripted models answer plain text to "unusable": Quick fill takes over.
    await idea.fill("this is unusable");
    await run.click();
    await expect(dialog.getByRole("status").filter({ hasText: "AI is unavailable right now, so I filled in what I could find in your text." })).toBeVisible();
    await expect(idea).toHaveValue("this is unusable");
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My own title");

    // A failed request.
    await page.route("**/api/ai/autofill", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) }));
    await run.click();
    await expect(dialog.getByRole("status").filter({ hasText: "Auto-fill isn't available right now" })).toBeVisible();
    await expect(idea).toHaveValue("this is unusable");
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My own title");

    // A usable story fills the empty fields, keeps the typed title and offers its own.
    await page.unroute("**/api/ai/autofill");
    await idea.fill(`create a story named "Mocked title" in project "Project A" due 2031-01-02 status todo weight 3`);
    await run.click();
    await expect(dialog.getByRole("status").filter({ hasText: /Filled \d+ fields/ })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My own title");
    await dialog.getByRole("button", { name: /Use suggestion for story name/ }).click();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("Mocked title");
    await expect(dialog.getByRole("status").filter({ hasText: /Couldn't|isn't available/ })).toHaveCount(0);
  });

  test("14/15. users see 'story' and readable statuses, including in old entries", async ({ page, context, emulator }) => {
    const { workspace, project, alice } = await seedAlice(emulator, context);
    const old = (description: string, metadata?: string) =>
      emulator.insert("activities", {
        workspaceId: workspace.$id, projectId: project.$id, userId: alice.$id, userName: "Alice",
        eventCategory: "tasks", action: "status_changed", entityType: "task", entityName: "Legacy", description,
        ...(metadata ? { metadata } : {}),
      });
    await old("Task created");
    await old("Status changed from IN_PROGRESS to IN_REVIEW", JSON.stringify({ previousStatus: "IN_PROGRESS", newStatus: "IN_REVIEW" }));
    await old("Reordered 3 task(s)");

    await page.goto(`/workspaces/${workspace.$id}/activity`);
    const main = page.locator("#main-content");
    await expect(main.getByText("Story created")).toBeVisible();
    await expect(main.getByText("Status changed from In Progress to In Review")).toBeVisible();
    await expect(main.getByText("Reordered 3 stories")).toBeVisible();
    await expect(main.getByText(/IN_PROGRESS|IN_REVIEW|task\(s\)|Task created/)).toHaveCount(0);
    await expect(main.getByRole("cell", { name: /^tasks$/ })).toHaveCount(0);

    await main.getByRole("row").filter({ hasText: "Status changed from In Progress to In Review" }).getByRole("button", { name: "Show activity details" }).click();
    const details = page.getByRole("dialog");
    await expect(details.getByText(/"previousStatus": "In Progress"/)).toBeVisible();
    await expect(details.getByText(/IN_PROGRESS/)).toHaveCount(0);

    const { member } = { member: (await emulator.all("members"))[0] };
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "One story" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?tab=health`);
    await expect(page.getByText("Total stories", { exact: true })).toBeVisible();
    await expect(page.getByText("Total tasks", { exact: true })).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByPlaceholder("Search stories, projects, comments...")).toBeVisible();
  });

  test("16. the empty table says 'No stories yet' unless a filter is on, with a create button when allowed", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    const table = page.getByRole("table");
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(table.getByText("No stories yet.")).toBeVisible();
    await expect(table.getByText("No stories match these filters.")).toHaveCount(0);
    await table.getByRole("button", { name: "Create a story" }).click();
    await expect(page.getByRole("dialog", { name: "Create a story" })).toBeVisible();
    await page.keyboard.press("Escape");

    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Open story", status: "TODO" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table&status=DONE`);
    await expect(table.getByText("No stories match these filters.")).toBeVisible();
    await expect(table.getByRole("button", { name: "Create a story" })).toHaveCount(0);

    // A viewer gets the message without the button.
    const viewer = await emulator.user("Vic");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: viewer.$id, role: "VIEWER" });
    const empty = await emulator.project(workspace.$id, "Empty project");
    await context.clearCookies();
    await signIn(context, emulator, viewer.$id);
    await page.goto(`/workspaces/${workspace.$id}/projects/${empty.$id}?task-view=table`);
    await expect(table.getByText("No stories yet.")).toBeVisible();
    await expect(table.getByRole("button", { name: "Create a story" })).toHaveCount(0);
  });

  test("17. delete dialogs name the project or story and say what goes with it", async ({ page, context, emulator }) => {
    const { workspace, project, member } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "First story" });
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Second story" });

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "Actions for First story" }).click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    const storyDialog = page.getByRole("dialog", { name: 'Delete "First story"?' });
    await expect(storyDialog).toBeVisible();
    await expect(storyDialog.getByText("Its comments, notifications and dependency links are deleted too.", { exact: false }).last()).toBeVisible();
    await storyDialog.getByRole("button", { name: "Cancel" }).click();
    expect((await emulator.all("tasks")).length).toBe(2);

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}/settings`);
    await page.getByRole("button", { name: "Delete Project" }).click();
    const projectDialog = page.getByRole("dialog", { name: 'Delete "Project A"?' });
    await expect(projectDialog).toBeVisible();
    await expect(projectDialog.getByText("All 2 of its stories, with their comments and notifications, are deleted too.", { exact: false }).last()).toBeVisible();
    await projectDialog.getByRole("button", { name: "Cancel" }).click();
    expect((await emulator.all("projects")).length).toBe(1);
  });
});
