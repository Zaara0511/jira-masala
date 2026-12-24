import { expect, seedAlice, test } from "./fixtures";

const PROMPT = 'Create a story named "QA-AI-Story" in project "Project A" due 2026-12-25 status Todo weight 2 assigned to me';

test.describe("AI assistant (Phase B)", () => {
  test("BUG-05/06: the proposal keeps every requested field and creates exactly one story", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);

    await page.getByRole("button", { name: "Open AI assistant" }).click();
    await page.getByLabel("Message the assistant").fill(PROMPT);
    await page.getByLabel("Message the assistant").press("Enter");

    const card = page.getByText("AI Generated Story").locator("xpath=ancestor::div[contains(@class,'rounded')][1]");
    await expect(card).toBeVisible();
    // BUG-06: requested values are shown and preselected.
    await expect(card.getByText("Project A")).toBeVisible();
    await expect(card.getByLabel("Status")).toHaveText("Todo");
    await expect(card.getByText("December 25th, 2026")).toBeVisible();
    await expect(card.getByLabel("Assignee")).toContainText("Alice");

    const create = card.getByRole("button", { name: "Create Story" });
    await expect(create).toBeEnabled();
    // Double-click, as a user would when the UI seems slow.
    await create.dblclick();

    await expect(page.getByText(/Story QA-AI-Story created/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Story" })).toHaveCount(0);

    // Close and reopen the panel: the card must stay "created" (BUG-05).
    await page.getByRole("button", { name: "Close Assistant" }).click();
    await page.getByRole("button", { name: "Open AI assistant" }).click();
    await expect(page.getByText(/Story QA-AI-Story created/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Story" })).toHaveCount(0);

    // Verify against the actual database record.
    const stories = (await emulator.all("tasks")).filter((t) => t.name === "QA-AI-Story");
    expect(stories).toHaveLength(1);
    expect(stories[0]).toMatchObject({
      status: "TODO",
      weight: 2,
      projectId: project.$id,
      assigneeId: member.$id,
      dueDate: "2026-12-25T00:00:00.000+00:00",
    });
  });

  test("BUG-31: the proposal card fits the panel at 1079 px", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1079, height: 800 });
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("button", { name: "Open AI assistant" }).click();

    const input = page.getByLabel("Message the assistant");
    // Placeholder fits on one line.
    const placeholderFits = await input.evaluate((el: HTMLTextAreaElement) => el.scrollHeight <= el.clientHeight + 2);
    expect(placeholderFits).toBe(true);

    await input.fill(PROMPT);
    await input.press("Enter");
    const panel = page.getByRole("dialog", { name: "AI assistant" });
    const create = panel.getByRole("button", { name: "Create Story" });
    await expect(create).toBeVisible();

    const panelBox = (await panel.boundingBox())!;
    const buttonBox = (await create.boundingBox())!;
    expect(buttonBox.x).toBeGreaterThanOrEqual(panelBox.x);
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);

    const scroller = panel.locator("[aria-live='polite']");
    const overflow = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("BUG-14: one progress indicator, no empty bubble, and a timeout message with retry", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("button", { name: "Open AI assistant" }).click();

    await page.getByLabel("Message the assistant").fill("slow please");
    await page.getByLabel("Message the assistant").press("Enter");

    await expect(page.getByLabel("Assistant is typing")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Stop generating" })).toBeVisible();

    // The scripted model stalls longer than the configured first-chunk timeout.
    await expect(page.getByText("The assistant took too long to respond.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel("Assistant is typing")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    // No empty assistant bubbles were left behind.
    const emptyBubbles = await page.locator(".bg-muted.rounded-xl").evaluateAll(
      (els) => els.filter((el) => !el.textContent?.trim()).length,
    );
    expect(emptyBubbles).toBe(0);
  });

  test("BUG-15: a tool-based reply shows legacy due dates on the intended day", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "QA-Task UI created", dueDate: "2026-12-16T18:30:00.000Z" });
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("button", { name: "Open AI assistant" }).click();
    await page.getByLabel("Message the assistant").fill("What is assigned to me?");
    await page.getByLabel("Message the assistant").press("Enter");

    // BUG-15: the legacy IST-stored Dec 17 date is reported as Dec 17.
    await expect(page.getByText("QA-Task UI created — Due Date: 2026-12-17")).toBeVisible();
  });
});
