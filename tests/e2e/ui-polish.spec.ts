import { expect, seedAlice, signIn, test } from "./fixtures";

/** Original's dark mode, switched on through the theme picker (the account menu's one theme control). */
async function chooseDarkMode(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: /Themes/ }).click();
  await page.getByRole("dialog", { name: "Themes" }).getByRole("group", { name: "Light or dark" }).getByText("Dark", { exact: true }).click();
  await page.keyboard.press("Escape");
}


test.describe("UI polish and accessibility", () => {
  test("dark mode can be switched on from the theme picker and is remembered", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    await chooseDarkMode(page);
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("only the author sees edit and delete on a comment", async ({ page, context, emulator }) => {
    const { alice, workspace, member, project } = await seedAlice(emulator, context);
    const bob = await emulator.user("Bob");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: bob.$id, role: "MEMBER" });
    const t = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Thread" });
    const base = { workspaceId: workspace.$id, projectId: project.$id, taskId: t.$id, isEdited: false };
    await emulator.insert("comments", { ...base, authorId: alice.$id, authorName: "Alice", content: "Mine" });
    await emulator.insert("comments", { ...base, authorId: bob.$id, authorName: "Bob", content: "Bob's note" });

    await page.goto(`/workspaces/${workspace.$id}/tasks/${t.$id}`);
    await expect(page.getByText("Bob's note")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit comment" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Delete comment" })).toHaveCount(1);

    // Deleting asks for confirmation in the app's own dialog.
    await page.getByRole("button", { name: "Delete comment" }).click({ force: true });
    const dialog = page.getByRole("dialog", { name: "Delete comment" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("Mine")).toBeVisible();
  });

  test("a member sees no Delete Project button; the API refuses too", async ({ page, context, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace } = await emulator.workspace("Shared", alice);
    const project = await emulator.project(workspace.$id, "Keep me");
    const carol = await emulator.user("Carol");
    await emulator.insert("members", { workspaceId: workspace.$id, userId: carol.$id, role: "MEMBER" });
    await signIn(context, emulator, carol.$id);

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}/settings`);
    await expect(page.getByText("Only workspace admins can delete a project.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete Project" })).toHaveCount(0);
    const res = await page.request.delete(`/api/projects/${project.$id}`);
    expect(res.status()).toBe(403);
  });

  test("modals have accessible names and global search works from the keyboard", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Keyboard story" });

    await page.goto(`/workspaces/${workspace.$id}?create-task=true`);
    await expect(page.getByRole("dialog", { name: "Create a story" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Search" }).click();
    const search = page.getByRole("dialog", { name: "Search this workspace" });
    await search.getByRole("combobox", { name: "Search stories, projects and comments" }).fill("Keyboard");
    await expect(search.getByRole("option", { name: /Keyboard story/ })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/tasks\//);
  });

  test("icon-only controls in the sidebar and dashboard have names", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create project" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Notifications" })).toBeVisible();
    await page.getByRole("button", { name: "New story" }).first().click();
    await expect(page.getByRole("dialog", { name: "Create a story" })).toBeVisible();
  });
});
