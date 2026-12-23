import { expect, seedAlice, test } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * The Create story form around auto-fill (scripted model): a false
 * "offline" from the browser, required fields that are out of sight,
 * priority and assignee before a project is chosen, asking before work is
 * lost, and gibberish. Run in Original and one artistic theme, on desktop
 * and at mobile width.
 */

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Create a story" });
const ideaBox = (page: Page) => dialogOf(page).getByRole("textbox", { name: "Story idea" });
const runButton = (page: Page) => dialogOf(page).getByRole("button", { name: /^(Auto-fill|Try again)$/ });
const status = (page: Page) => dialogOf(page).getByRole("status");
const nameBox = (page: Page) => dialogOf(page).getByRole("textbox", { name: /^Story Name/ });
const discard = (page: Page) => page.getByRole("dialog", { name: "Discard this story?" });
const label = (page: Page, text: string) => dialogOf(page).locator("label").filter({ hasText: text });

const THEMES = [
  { name: "Original", storage: {} },
  { name: "Sweet Shop", storage: { "jm-theme": "sweet-shop" } },
] as const;
const SIZES = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
] as const;

const useTheme = (page: Page, storage: Record<string, string>) =>
  page.addInitScript((v) => {
    for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
  }, storage);

test.describe("Create story form", () => {
  test("a false 'offline' from the browser stops nothing: auto-fill runs and the story saves", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    // Chrome can report offline while the internet works.
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }));
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));

    await page.getByRole("button", { name: "New", exact: true }).click();
    await ideaBox(page).fill("Fix login bug, assign to me, due 2031-01-02");
    await runButton(page).click();
    await expect(status(page)).toContainText(/Filled \d+ fields/);
    await expect(status(page)).not.toContainText("offline");

    await dialogOf(page).getByRole("button", { name: "Create story" }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect.poll(async () => (await emulator.all("tasks")).map((t) => t.name)).toContain("Implement Fix login bug, assign to me, due 2031-01-02");
  });

  test("a request that really fails says it couldn't reach the server, and the idea is kept", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await ideaBox(page).fill("Fix login bug");
    await page.route("**/api/ai/autofill", (r) => r.abort("internetdisconnected"));
    await runButton(page).click();
    await expect(status(page)).toContainText("Couldn't reach the server");
    await expect(ideaBox(page)).toHaveValue("Fix login bug");
  });

  test("priority and assignee wait for a project, then apply without another AI call; Undo covers them; my own choice wins", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { workspace } = await seedAlice(emulator, context);
    let calls = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/ai/autofill")) calls++;
    });
    await page.goto(`/workspaces/${workspace.$id}/tasks`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = dialogOf(page);
    const priority = dialog.getByRole("combobox").filter({ hasText: /Urgent|No priority|Low/ });
    const assignee = dialog.getByRole("combobox").filter({ hasText: /Alice|Select assignee/ });

    await ideaBox(page).fill("Urgent: checkout crashes on iPhone, assign to me");
    await runButton(page).click();
    await expect(status(page)).toContainText("Choose a project to apply: Urgent, assigned to you");
    await expect(assignee).toContainText("Select assignee");
    await expect(priority).toContainText("No priority");

    await dialog.getByRole("combobox").filter({ hasText: "Select project" }).click();
    await page.getByRole("option", { name: "Project A" }).click();
    await expect(assignee).toContainText("Alice");
    await expect(priority).toContainText("Urgent");
    await expect(label(page, "Assignee").getByText("AI")).toBeVisible();
    await expect(label(page, "Priority").getByText("AI")).toBeVisible();
    await expect(status(page)).not.toContainText("Choose a project to apply");
    expect(calls).toBe(1);

    await dialog.getByRole("button", { name: "Undo" }).click();
    await expect(assignee).toContainText("Select assignee");
    await expect(priority).toContainText("No priority");

    // Start again; this time I pick Low myself before choosing a project.
    await page.keyboard.press("Escape");
    await discard(page).getByRole("button", { name: "Discard" }).click();
    await page.getByRole("button", { name: "New", exact: true }).click();
    await ideaBox(page).fill("Urgent: checkout crashes on iPhone, assign to me");
    await runButton(page).click();
    await expect(status(page)).toContainText("Choose a project to apply");
    await priority.click();
    await page.getByRole("option", { name: "Low" }).click();
    await dialog.getByRole("combobox").filter({ hasText: "Select project" }).click();
    await page.getByRole("option", { name: "Project A" }).click();
    await expect(assignee).toContainText("Alice");
    await expect(priority).toContainText("Low");
    expect(calls).toBe(2);
  });

  test("gibberish gets only the question, no invented title", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    await ideaBox(page).fill("asdfgh");
    await runButton(page).click();
    await expect(dialogOf(page).getByText("One question:")).toBeVisible();
    await expect(nameBox(page)).toHaveValue("");
    await expect(dialogOf(page).getByRole("textbox", { name: /^Description/ })).toHaveValue("");
    await expect(dialogOf(page).getByText(/Filled \d+ field/)).toHaveCount(0);
    await expect(dialogOf(page).getByText("Clarify task")).toHaveCount(0);
  });

  for (const theme of THEMES) {
    for (const size of SIZES) {
      test(`${theme.name}, ${size.name}: missing fields are pointed out and focused; the form asks before discarding`, async ({ page, context, emulator }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await useTheme(page, theme.storage);
        const { workspace, project } = await seedAlice(emulator, context);
        await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
        const open = async () => {
          await page.getByRole("button", { name: "New", exact: true }).click();
          await expect(ideaBox(page)).toBeVisible();
        };

        // An empty form closes straight away.
        await open();
        await page.keyboard.press("Escape");
        await expect(dialogOf(page)).toHaveCount(0);
        await expect(discard(page)).toHaveCount(0);

        // Keyboard only: idea, Ctrl/Cmd+Enter, then Create story.
        await open();
        await ideaBox(page).focus();
        await page.keyboard.type("Fix login bug, assign to me");
        await page.keyboard.press("ControlOrMeta+Enter");
        await expect(status(page)).toContainText(/Filled \d+ fields/);
        await expect(status(page)).toContainText("Still needed: due date");
        await dialogOf(page).getByRole("button", { name: "Create story" }).focus();
        await page.keyboard.press("Enter");
        await expect(dialogOf(page).getByText("Add a due date to create this story.")).toBeVisible();
        const focused = page.locator(":focus");
        await expect(focused).toContainText("Select date");
        await expect(focused).toBeInViewport();
        await expect(dialogOf(page)).toBeVisible();

        // Escape with content asks first; Keep editing keeps everything.
        await page.keyboard.press("Escape");
        await expect(discard(page)).toBeVisible();
        await discard(page).getByRole("button", { name: "Keep editing" }).click();
        await expect(discard(page)).toHaveCount(0);
        await expect(ideaBox(page)).toHaveValue("Fix login bug, assign to me");

        // Cancel asks too; Discard closes.
        await dialogOf(page).getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(discard(page)).toBeVisible();
        await discard(page).getByRole("button", { name: "Discard" }).click();
        await expect(dialogOf(page)).toHaveCount(0);

        // Clicking outside asks.
        await open();
        await nameBox(page).fill("My title");
        await page.mouse.click(5, 5);
        await expect(discard(page)).toBeVisible();
        await discard(page).getByRole("button", { name: "Keep editing" }).click();
        await expect(nameBox(page)).toHaveValue("My title");
        if (size.name === "desktop") {
          // The dialog's own close button asks too.
          await dialogOf(page).getByRole("button", { name: "Close" }).click();
          await expect(discard(page)).toBeVisible();
          await discard(page).getByRole("button", { name: "Discard" }).click();
          await expect(dialogOf(page)).toHaveCount(0);
        }
      });
    }
  }
});
