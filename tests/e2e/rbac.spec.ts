import { expect, signIn, test, type Emulator } from "./fixtures";

/** Owner Olivia (creator), admin Adam, member Mia, viewer Vic; projects Payments and Secret (private). */
async function world(emulator: Emulator) {
  const olivia = await emulator.user("Olivia");
  const { workspace, member: oliviaM } = await emulator.workspace("Acme", olivia);
  const adam = await emulator.user("Adam");
  const mia = await emulator.user("Mia");
  const vic = await emulator.user("Vic");
  const adamM = await emulator.insert("members", { workspaceId: workspace.$id, userId: adam.$id, role: "ADMIN" });
  const miaM = await emulator.insert("members", { workspaceId: workspace.$id, userId: mia.$id, role: "MEMBER" });
  const vicM = await emulator.insert("members", { workspaceId: workspace.$id, userId: vic.$id, role: "VIEWER" });
  const payments = await emulator.project(workspace.$id, "Payments");
  const story = await emulator.task({ workspaceId: workspace.$id, projectId: payments.$id, assigneeId: miaM.$id, name: "Checkout" });
  return { olivia, adam, mia, vic, oliviaM, adamM, miaM, vicM, workspace, payments, story };
}

test.describe("Role management", () => {
  test("an owner changes a member to viewer with confirmation, and the viewer's UI becomes read-only", async ({ page, context, browser, emulator }) => {
    const w = await world(emulator);
    await signIn(context, emulator, w.olivia.$id);
    await page.goto(`/workspaces/${w.workspace.$id}/members`);

    const members = page.getByRole("list", { name: "Workspace members" });
    await expect(members.getByRole("listitem").filter({ hasText: "Olivia" }).getByText("Owner", { exact: true })).toBeVisible();
    await expect(page.getByText("Your role: Owner")).toBeVisible();

    await page.getByRole("button", { name: "Actions for Mia" }).click();
    await page.getByRole("menuitem", { name: "Make Viewer" }).click();
    const dialog = page.getByRole("dialog", { name: "Change Mia's role to Viewer?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Change role" }).click();
    await expect(members.getByRole("listitem").filter({ hasText: "Mia" }).getByText("Viewer", { exact: true })).toBeVisible();
    expect((await emulator.all("members")).find((m) => m.$id === w.miaM.$id)?.role).toBe("VIEWER");

    // Mia's own session now sees a read-only workspace.
    const miaContext = await browser.newContext();
    await signIn(miaContext, emulator, w.mia.$id);
    const miaPage = await miaContext.newPage();
    await miaPage.goto(`/workspaces/${w.workspace.$id}/tasks/${w.story.$id}`);
    await expect(miaPage.getByRole("heading", { name: "Description" })).toBeVisible();
    await expect(miaPage.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(miaPage.getByText("Your role in this project does not include commenting.")).toBeVisible();
    await expect(miaPage.getByRole("button", { name: "Add blocker" })).toHaveCount(0);
    await expect(miaPage.getByRole("button", { name: "Open AI assistant" })).toHaveCount(0);
    // And the server refuses a direct write anyway.
    const res = await miaPage.request.patch(`/api/tasks/${w.story.$id}`, { data: { name: "Hacked" } });
    expect(res.status()).toBe(403);
    await miaContext.close();
  });

  test("an admin sees no controls for the owner and cannot make owners", async ({ page, context, emulator }) => {
    const w = await world(emulator);
    await signIn(context, emulator, w.adam.$id);
    await page.goto(`/workspaces/${w.workspace.$id}/members`);
    await page.getByRole("button", { name: "Actions for Olivia" }).click();
    await expect(page.getByRole("menuitem", { name: /^Make / })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Remove Olivia" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Actions for Mia" }).click();
    await expect(page.getByRole("menuitem", { name: "Make Admin" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Make Owner" })).toHaveCount(0);
    // The invite panel is there for admins.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("textbox", { name: "Invite link" })).toHaveValue(/\/join\/ABC123$/);
  });

  test("a member sees no invite link, no role controls, and can only leave", async ({ page, context, emulator }) => {
    const w = await world(emulator);
    await signIn(context, emulator, w.mia.$id);
    await page.goto(`/workspaces/${w.workspace.$id}/members`);
    await expect(page.getByRole("textbox", { name: "Invite link" })).toHaveCount(0);
    await page.getByRole("button", { name: "Actions for Vic" }).click();
    await expect(page.getByRole("menuitem", { name: /^Make / })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Remove Vic" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Actions for Mia" }).click();
    await page.getByRole("menuitem", { name: "Leave workspace" }).click();
    await page.getByRole("dialog", { name: "Leave workspace?" }).getByRole("button", { name: "Leave" }).click();
    await expect(page).not.toHaveURL(new RegExp(`/workspaces/${w.workspace.$id}/members`));
    expect((await emulator.all("members")).some((m) => m.$id === w.miaM.$id)).toBe(false);
  });

  test("the roles explainer shows what each role can do", async ({ page, context, emulator }) => {
    const w = await world(emulator);
    await signIn(context, emulator, w.vic.$id);
    await page.goto(`/workspaces/${w.workspace.$id}/members`);
    await page.getByText("What can each role do?").click();
    const table = page.getByRole("table", { name: "Workspace role permissions" });
    await expect(table.getByRole("row", { name: /delete the workspace/ }).getByLabel("Yes")).toHaveCount(1);
  });
});

test.describe("Project roles and private projects", () => {
  test("an owner gives a viewer a project role and makes another project private", async ({ page, context, browser, emulator }) => {
    const w = await world(emulator);
    const secret = await emulator.project(w.workspace.$id, "Secret");
    await signIn(context, emulator, w.olivia.$id);

    // Raise Vic to Project member on Payments.
    await page.goto(`/workspaces/${w.workspace.$id}/projects/${w.payments.$id}/settings`);
    const panel = page.getByRole("list", { name: "Project members" });
    await expect(panel.getByRole("listitem").filter({ hasText: "Olivia" }).getByText("Workspace admin: administers every project")).toBeVisible();
    await page.getByRole("combobox", { name: "Project role for Vic" }).click();
    await page.getByRole("option", { name: "Project member" }).click();
    await expect(panel.getByRole("listitem").filter({ hasText: "Vic" }).getByText("Set for this project")).toBeVisible();

    // Make Secret private.
    await page.goto(`/workspaces/${w.workspace.$id}/projects/${secret.$id}/settings`);
    await page.getByRole("button", { name: "Make private" }).click();
    await page.getByRole("dialog", { name: "Make this project private?" }).getByRole("button", { name: "Make private" }).click();
    await expect(page.getByText("Private", { exact: true })).toBeVisible();

    // Vic: can now create stories in Payments, and cannot see Secret at all.
    const vicContext = await browser.newContext();
    await signIn(vicContext, emulator, w.vic.$id);
    const vicPage = await vicContext.newPage();
    await vicPage.goto(`/workspaces/${w.workspace.$id}/projects/${w.payments.$id}`);
    await expect(vicPage.getByRole("button", { name: "New", exact: true })).toBeVisible();
    await expect(vicPage.getByRole("link", { name: "Secret" })).toHaveCount(0);
    await vicPage.goto(`/workspaces/${w.workspace.$id}/projects/${secret.$id}`);
    await expect(vicPage.getByText("Project not found")).toBeVisible();
    const res = await vicPage.request.get(`/api/projects/${secret.$id}`);
    expect(res.status()).toBe(404);
    await vicContext.close();
  });

  test("a member sees project settings read-only and no delete", async ({ page, context, emulator }) => {
    const w = await world(emulator);
    await signIn(context, emulator, w.mia.$id);
    await page.goto(`/workspaces/${w.workspace.$id}/projects/${w.payments.$id}/settings`);
    await expect(page.getByText("Only project admins can change these settings.")).toBeVisible();
    await expect(page.getByLabel("Project Name")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Delete Project" })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: /Project role for/ })).toHaveCount(0);
  });
});
