import { expect, seedAlice, test } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Create Story auto-fill (scripted model, see mock-provider.ts):
 * your values survive, Undo, no re-apply on refetch, Kanban status kept,
 * edits during loading, Cancel, project/assignee check, keyboard, errors.
 */

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Create a story" });
const ideaBox = (page: Page) => dialogOf(page).getByRole("textbox", { name: "Story idea" });
const runButton = (page: Page) => dialogOf(page).getByRole("button", { name: /^(Auto-fill|Try again)$/ });
const status = (page: Page) => dialogOf(page).getByRole("status");
const label = (page: Page, text: string) => dialogOf(page).locator("label").filter({ hasText: text });

test.describe("Create Story auto-fill", () => {
  test("fills only empty fields, keeps the Kanban status and my values, and Undo restores them", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    await page.locator("[data-kanban-column=IN_REVIEW]").getByRole("button", { name: /New story/ }).click();
    const dialog = dialogOf(page);
    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("My own title");

    await ideaBox(page).fill("Build driver registration with OTP, assign to me, due 2031-01-02");
    await runButton(page).click();
    await expect(status(page)).toContainText(/Filled \d+ fields/);

    // My title and the column's status are kept; empty fields are filled.
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My own title");
    await expect(dialog.getByRole("combobox").filter({ hasText: "In Review" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Use suggestion for story name: Implement Build driver/ })).toBeVisible();
    const description = dialog.getByRole("textbox", { name: /^Description/ });
    await expect(description).toHaveValue(/Scripted description[\s\S]*\n\nAcceptance criteria:\n- The change works as described\n- /);
    await expect(dialog.getByRole("combobox").filter({ hasText: "Alice" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "3 points", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(label(page, "Description").getByText("AI")).toBeVisible();
    await expect(label(page, "Story Name").getByText("AI")).toHaveCount(0);

    // Editing a filled field removes its AI label.
    await description.click();
    await description.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.type(" More.");
    await expect(label(page, "Description").getByText("AI")).toHaveCount(0);
    await expect(label(page, "Assignee").getByText("AI")).toBeVisible();

    // Undo puts back what was there; a field I edited since is kept.
    await dialog.getByRole("button", { name: "Undo" }).click();
    await expect(status(page)).toContainText("Undone. Your own edits were kept.");
    await expect(dialog.getByRole("combobox").filter({ hasText: "Select assignee" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "3 points", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(description).toHaveValue(/More\.$/);
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My own title");
    await expect(dialog.getByRole("combobox").filter({ hasText: "In Review" })).toBeVisible();
    await expect(dialog.getByText("AI", { exact: true })).toHaveCount(0);
  });

  test("a refetch never applies the result again, and Try again only replaces fields still marked AI", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    // Lists are fresh for 60 s; the clock lets the test make them stale.
    await page.clock.install();
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);

    await ideaBox(page).fill("Fix login bug weight 5");
    await runButton(page).click();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("Implement Fix login bug weight 5");
    await expect(dialog.getByRole("combobox").filter({ hasText: "Backlog" })).toBeVisible();

    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("Edited by me");
    await dialog.getByRole("combobox").filter({ hasText: "Backlog" }).click();
    await page.getByRole("option", { name: "Todo" }).click();

    // Once stale, window focus refetches projects and members; nothing re-applies.
    await page.clock.fastForward("01:05");
    const refetch = page.waitForResponse((r) => /\/api\/(projects|members)\?/.test(r.url()), { timeout: 10_000 });
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      window.dispatchEvent(new Event("visibilitychange"));
    });
    expect((await refetch).ok()).toBe(true);
    await page.waitForTimeout(500);
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("Edited by me");
    await expect(dialog.getByRole("combobox").filter({ hasText: "Todo" })).toBeVisible();

    // Try again: the estimate (still AI) changes; my title and status stay.
    await ideaBox(page).fill("Fix login bug weight 8");
    await runButton(page).click();
    await expect(dialog.getByRole("button", { name: "8 points", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("Edited by me");
    await expect(dialog.getByRole("combobox").filter({ hasText: "Todo" })).toBeVisible();
  });

  test("a field edited while loading is never touched, and Cancel keeps everything", async ({ page, context, emulator }) => {
    test.setTimeout(60_000);
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);

    // "slow" makes the scripted model wait 8 s.
    await ideaBox(page).fill("slow: add an export button");
    await runButton(page).click();
    await expect(status(page)).toContainText("Filling in the form…");
    await expect(dialog.getByRole("button", { name: "Generating…" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("Typed while loading");
    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("");
    await expect(status(page)).toContainText(/Filled \d+ fields/, { timeout: 20_000 });
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("");
    await expect(dialog.getByRole("textbox", { name: /^Description/ })).toHaveValue(/Scripted description/);

    // Cancel: nothing changes, the text stays.
    await dialog.getByRole("button", { name: "Undo" }).click();
    await expect(status(page)).toHaveText("Undone.");
    await runButton(page).click();
    await dialog.getByRole("button", { name: "Cancel auto-fill" }).click();
    await expect(status(page)).toContainText("Cancelled. Your text is kept.");
    await expect(ideaBox(page)).toHaveValue("slow: add an export button");
    await page.waitForTimeout(9000);
    await expect(dialog.getByRole("textbox", { name: /^Description/ })).toHaveValue("");
  });

  test("changing the project clears an assignee who can't work there, and says so", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    const bob = await emulator.user("Bob Builder");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: bob.$id, role: "MEMBER" });
    await emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret", imageUrl: "", isPrivate: true });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);

    await ideaBox(page).fill("Fix the onboarding emails, assign to Bob");
    await runButton(page).click();
    await expect(dialog.getByRole("combobox").filter({ hasText: "Bob Builder" })).toBeVisible();

    await dialog.getByRole("combobox").filter({ hasText: "Project A" }).click();
    await page.getByRole("option", { name: "Secret" }).click();
    await expect(dialog.getByRole("combobox").filter({ hasText: "Select assignee" })).toBeVisible();
    await expect(status(page)).toContainText("Bob Builder can't be assigned stories in Secret, so the assignee was cleared.");
  });

  test("keyboard: examples fill the box, Ctrl/Cmd+Enter runs; a vague idea gets one question", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);

    await dialog.getByRole("button", { name: "Fix login bug", exact: true }).click();
    await expect(ideaBox(page)).toHaveValue("Fix login bug");
    await expect(ideaBox(page)).toBeFocused();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("");

    await ideaBox(page).fill("asdfgh");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(dialog.getByText("One question:")).toBeVisible();
    await expect(dialog.getByText("What should this story change?")).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("");
  });

  test("friendly messages for limits, a missing key and offline; the idea is kept", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await ideaBox(page).fill("Fix login bug");

    const reply = (status: number, code: string) =>
      page.route("**/api/ai/autofill", (r) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: code, code }) }));
    await reply(429, "RATE_LIMITED");
    await runButton(page).click();
    await expect(status(page)).toContainText("You've used Auto-fill a lot in the last minute");
    await page.unroute("**/api/ai/autofill");

    await reply(503, "AI_NOT_CONFIGURED");
    await runButton(page).click();
    await expect(status(page)).toContainText("Auto-fill isn't set up on this server yet");
    await page.unroute("**/api/ai/autofill");

    await reply(504, "AI_TIMEOUT");
    await runButton(page).click();
    await expect(status(page)).toContainText("Auto-fill took too long");
    await page.unroute("**/api/ai/autofill");

    await context.setOffline(true);
    await runButton(page).click();
    await expect(status(page)).toContainText("Couldn't reach the server");
    await context.setOffline(false);
    await expect(ideaBox(page)).toHaveValue("Fix login bug");
  });

  test("when AI is unavailable, Quick fill fills what the text says and says so; the privacy note is shown", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByText("Your idea is sent to an AI service. Don't include private information.")).toBeVisible();

    // "quota": both scripted providers are out of quota.
    await ideaBox(page).fill("Fix the quota banner, assign to me, urgent, 5 points, due 2031-01-02");
    await runButton(page).click();
    await expect(status(page)).toContainText("AI is unavailable right now, so I filled in what I could find in your text.");
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("Fix the quota banner");
    await expect(dialog.getByRole("combobox").filter({ hasText: "Alice" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "5 points", exact: true })).toHaveAttribute("aria-pressed", "true");
    // No invented description.
    await expect(dialog.getByRole("textbox", { name: /^Description/ })).toHaveValue("");
  });

  test("Undo after 'Use suggestion' brings back the text I wrote", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);
    const description = dialog.getByRole("textbox", { name: /^Description/ });
    await description.fill("My own notes about this story.");
    await dialog.getByRole("textbox", { name: /^Story Name/ }).fill("My title");

    await ideaBox(page).fill("Add CSV export to reports");
    await runButton(page).click();
    await expect(status(page)).toContainText(/Filled \d+ fields/);
    await expect(description).toHaveValue("My own notes about this story.");

    await dialog.getByRole("button", { name: /Use suggestion for description/ }).click();
    await expect(description).toHaveValue(/Scripted description/);
    await dialog.getByRole("button", { name: /Use suggestion for story name/ }).click();
    await expect(status(page)).toContainText("Suggestion used.");

    // Undo goes back one step at a time: the title, then the description.
    await dialog.getByRole("button", { name: "Undo" }).click();
    await expect(dialog.getByRole("textbox", { name: /^Story Name/ })).toHaveValue("My title");
    await expect(description).toHaveValue(/Scripted description/);
    await dialog.getByRole("button", { name: "Undo" }).click();
    await expect(description).toHaveValue("My own notes about this story.");
    await expect(dialog.getByRole("button", { name: /Use suggestion for description/ })).toBeVisible();
    await expect(label(page, "Description").getByText("AI")).toHaveCount(0);
  });
});
