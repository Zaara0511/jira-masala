import { expect, seedAlice, signIn, test } from "./fixtures";

const today = () => new Date();
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (n: number) => { const d = today(); d.setDate(d.getDate() + n); return d; };

test.describe("Frontend and UX (Phase E)", () => {
  test("BUG-12: a busy calendar day shows +N more and a popup with every story", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const day = key(addDays(2));
    for (let i = 0; i < 9; i++) {
      await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: `Cal story ${i} ${"with a very long title ".repeat(3)}`, dueDate: `${day}T00:00:00.000Z` });
    }
    await page.goto(`/workspaces/${workspace.$id}/tasks?task-view=calendar`);
    const more = page.getByText(/^\+\d+ more$/);
    await expect(more).toBeVisible();
    // Visible events never spill out of their day cell.
    const overflowing = await page.locator(".rbc-event-content, .rbc-row-segment").evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > (el as HTMLElement).clientWidth + 1 && el.querySelector("p:not(.truncate)")).length,
    );
    expect(overflowing).toBe(0);
    await more.click();
    for (let i = 0; i < 9; i++) await expect(page.locator(".rbc-overlay").getByText(`Cal story ${i}`)).toBeVisible();
  });

  test("BUG-30: today is highlighted and the calendar arrows have names", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/tasks?task-view=calendar`);
    await expect(page.locator(".rbc-day-bg.rbc-today")).toHaveCount(1);
    const bg = await page.locator(".rbc-day-bg.rbc-today").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
    await expect(page.getByRole("button", { name: "Previous month" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next month" })).toBeVisible();
  });

  test("BUG-30: the chosen view survives reload and navigation", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/tasks`);
    await page.getByRole("tab", { name: "Kanban" }).click();
    await page.reload();
    await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAttribute("aria-selected", "true");
    await page.goto(`/workspaces/${workspace.$id}/tasks`);
    await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAttribute("aria-selected", "true");
  });

  test("BUG-13: a 3,000-character story name does not widen My Stories", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "x".repeat(3000) });
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/workspaces/${workspace.$id}/tasks?task-view=table`);
      await expect(page.getByRole("cell").first()).toBeVisible();
      const tableWidth = await page.locator("table").evaluate((t) => t.scrollWidth);
      expect(tableWidth, `table at ${width}px`).toBeLessThan(1600);
      await expect(page.getByRole("columnheader", { name: /Due Date/ })).toBeVisible();
    }
  });

  test("BUG-17: clicking a comment notification opens the story", async ({ page, context, emulator }) => {
    const { alice, workspace, member, project } = await seedAlice(emulator, context);
    const task = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Notified story" });
    await emulator.insert("notifications", {
      recipientId: alice.$id, workspaceId: workspace.$id, projectId: project.$id, taskId: task.$id,
      actorId: "bob", actorName: "Bob", type: "TASK_COMMENTED", title: "New comment on your task",
      message: 'Bob commented on "Notified story"', entityType: "comment", entityId: "comment-1", entityName: "Notified story", isRead: false,
    });
    await page.goto(`/workspaces/${workspace.$id}/notifications`);
    // An old entry, stored with "task" wording, is shown with "story" (QA-14).
    await page.getByRole("link", { name: /New comment on your story/ }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${task.$id}$`));
  });

  test("BUG-19: Privacy Policy and Terms pages load without signing in", async ({ page }) => {
    for (const [path, heading] of [["/privacy", "Privacy Policy"], ["/terms", "Terms of Service"]]) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
    await page.goto("/sign-up");
    await page.getByRole("link", { name: "Privacy Policy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test("BUG-20: pages send security headers and no X-Powered-By", async ({ request }) => {
    const res = await request.get("/sign-in");
    const h = res.headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["strict-transport-security"]).toContain("max-age=");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("BUG-22 / BUG-23: page headings match the page", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const task = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Heading story" });
    const cases: Array<[string, string]> = [
      [`/workspaces/${workspace.$id}`, "Home"],
      [`/workspaces/${workspace.$id}/notifications`, "Notifications"],
      [`/workspaces/${workspace.$id}/activity`, "Activity"],
      [`/workspaces/${workspace.$id}/tasks`, "My Stories"],
      [`/workspaces/${workspace.$id}/tasks/${task.$id}`, "Story details"],
      [`/workspaces/${workspace.$id}/projects/${project.$id}`, "Project A"],
    ];
    for (const [path, title] of cases) {
      await page.goto(path);
      // Exactly one top-level heading per page: the navbar's.
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(`${title} · Jira Masala`);
    }
    // BUG-23: the second card on the story page is "Description".
    await page.goto(`/workspaces/${workspace.$id}/tasks/${task.$id}`);
    await expect(page.getByText("Description", { exact: true })).toBeVisible();
    await expect(page.getByText("Overview", { exact: true })).toHaveCount(1);
    // BUG-30: the icon-only delete button has a name.
    await expect(page.getByRole("button", { name: "Delete story" })).toBeVisible();
  });

  test("BUG-25: empty required fields say Required", async ({ page, context, emulator }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page.getByText("Required")).toHaveCount(2);
    await expect(page.getByText("Invalid email")).toHaveCount(0);

    await page.goto("/sign-up");
    await page.getByRole("button", { name: "Register" }).click();
    await expect(page.getByText("Required")).toHaveCount(3);
    await expect(page.getByText("Minimum of 8 characters required")).toHaveCount(0);

    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}?create-task=true`);
    await page.getByRole("dialog").getByRole("button", { name: "Create story" }).click();
    await expect(page.getByRole("dialog").getByText("Invalid date")).toHaveCount(0);
    expect(await page.getByRole("dialog").getByText("Required").count()).toBeGreaterThanOrEqual(5);
  });

  test("BUG-27: Home uses relative wording and marks overdue stories", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const base = { workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id };
    await emulator.task({ ...base, name: "Soon", dueDate: `${key(addDays(4))}T00:00:00.000Z` });
    await emulator.task({ ...base, name: "Late", dueDate: `${key(addDays(-800))}T00:00:00.000Z` });
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.getByText("Due in 4 days")).toBeVisible();
    const late = page.getByText(/^Overdue · 2 years ago$/);
    await expect(late).toBeVisible();
    await expect(late).toHaveClass(/text-red-600/);
  });

  test("BUG-28: dropping a card does not make the page jump", async ({ page, context, emulator }) => {
    // Scrolled to the bottom (where the clamp happened) with the board
    // mid-screen, away from the drag library's edge auto-scroll zone.
    await page.setViewportSize({ width: 1280, height: 1000 });
    const { workspace, member, project } = await seedAlice(emulator, context);
    for (let i = 0; i < 4; i++) {
      await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: `Card ${i}`, status: "TODO", position: 1000 * (i + 1), weight: 3, dueDate: "2026-12-17T00:00:00.000Z" });
    }
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    const card = page.locator("[data-rfd-draggable-id]").filter({ hasText: "Card 0" });
    await card.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(300);
    const position = () => page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      boardTop: Math.round(document.querySelector("[data-rfd-droppable-id=TODO]")!.getBoundingClientRect().top),
    }));
    const before = await position();

    const box = (await card.boundingBox())!;
    const target = (await page.locator("[data-rfd-droppable-id=IN_PROGRESS]").boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 5);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) await page.mouse.move(box.x + 10 + ((target.x - box.x) * i) / 15, box.y + 20);
    await page.mouse.up();

    await expect.poll(async () => (await emulator.all("tasks")).find((t) => t.name === "Card 0")?.status).toBe("IN_PROGRESS");
    await page.waitForTimeout(1500); // let the refetch re-render the board
    // Before the fix the page jumped by ~130 px here.
    expect(await position()).toEqual(before);
  });

  test("BUG-29: a new comment appears immediately", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const task = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Commented" });
    await page.goto(`/workspaces/${workspace.$id}/tasks/${task.$id}`);
    await expect(page.getByText("No comments yet. Start the conversation!")).toBeVisible();

    // Slow the save down so "immediately" is distinguishable from "after the refetch".
    await page.route("**/api/comments", async (route) => {
      if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    await page.getByPlaceholder(/comment/i).fill("Looks good to me");
    await page.getByRole("button", { name: "Comment" }).click();

    await expect(page.getByText("Looks good to me")).toBeVisible({ timeout: 1000 });
    await expect(page.getByText("No comments yet. Start the conversation!")).toHaveCount(0);
    await expect(page.getByText("Posting…")).toBeVisible();
    await expect(page.getByText("Posting…")).toHaveCount(0, { timeout: 8000 });
    expect((await emulator.all("comments")).map((c) => c.content)).toEqual(["Looks good to me"]);
  });

  test("BUG-32: sign-up wording, autocomplete and a stable logo", async ({ page }) => {
    await page.goto("/sign-up");
    await expect(page.getByRole("button", { name: "Sign up with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign up with GitHub" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Login with/ })).toHaveCount(0);
    await expect(page.getByPlaceholder("Enter your name")).toHaveAttribute("autocomplete", "name");
    await expect(page.getByPlaceholder("Enter email address")).toHaveAttribute("autocomplete", "email");
    await expect(page.getByPlaceholder("Enter your password")).toHaveAttribute("autocomplete", "new-password");
    // The logo is an inline SVG (Phase 1, so it follows dark mode): nothing
    // to download, and a fixed height, so the header never shifts.
    const logo = page.getByRole("img", { name: "Jira-Masala" });
    await expect(logo).toBeVisible();
    const box = await logo.evaluate((svg) => svg.getBoundingClientRect().height);
    expect(box).toBe(56);
  });

  test("Sign-in through the UI works end to end and honours ?next", async ({ page, context, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace } = await emulator.workspace("Mine", alice);
    await page.goto(`/workspaces/${workspace.$id}/activity`);
    await expect(page).toHaveURL(/\/sign-in\?next=/);
    await page.getByPlaceholder(/email/i).fill("alice@example.com");
    await page.getByPlaceholder(/password/i).fill("password123");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/workspaces/${workspace.$id}/activity$`));
    void signIn;
    void context;
  });
});
