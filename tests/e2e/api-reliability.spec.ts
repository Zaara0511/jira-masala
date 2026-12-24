import { expect, signIn, test } from "./fixtures";

test.describe("API reliability and permissions (Phase D)", () => {
  test("BUG-33: signed-out page requests get a server-side redirect, not a 200", async ({ request }) => {
    const res = await request.get("/workspaces/some-id/tasks?x=1", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toBe("/sign-in?next=%2Fworkspaces%2Fsome-id%2Ftasks%3Fx%3D1");
  });

  test("BUG-33: the API answers signed-out callers with 401 JSON", async ({ request }) => {
    const res = await request.post("/api/workspaces", { multipart: {} });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("BUG-08: a bad OAuth callback redirects to sign-in with a message instead of a 500", async ({ page, request }) => {
    const res = await request.get("/oauth?userId=x&secret=y", { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    // Relative: never the server's internal origin.
    expect(res.headers()["location"]).toBe("/sign-in?error=oauth");

    await page.goto("/oauth?userId=x&secret=y");
    await expect(page.getByRole("alert").filter({ hasText: "Sign-in with Google or GitHub did not complete" })).toBeVisible();
  });

  test("BUG-21: a MEMBER sees read-only settings and no admin actions", async ({ page, context, emulator }) => {
    const alice = await emulator.user("Alice");
    const carol = await emulator.user("Carol");
    const { workspace } = await emulator.workspace("Shared", alice);
    await emulator.insert("members", { workspaceId: workspace.$id, userId: carol.$id, role: "MEMBER" });
    await signIn(context, emulator, carol.$id);

    await page.goto(`/workspaces/${workspace.$id}/settings`);
    await expect(page.getByText("Only workspace admins can change these settings.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete Workspace" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Reset invite link" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save Changes" })).toBeHidden();
    await expect(page.getByLabel("Workspace Name")).toBeDisabled();

    await page.goto(`/workspaces/${workspace.$id}/members`);
    // Any member may prepare a handover for a colleague, but must not see
    // admin or removal actions on someone else.
    await page.getByRole("button", { name: "Actions for Alice" }).click();
    await expect(page.getByRole("menuitem", { name: "Prepare handover" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Remove Alice" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Set as Administrator" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Actions for Carol" }).click();
    await expect(page.getByRole("menuitem", { name: "Leave workspace" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Set as Administrator" })).toHaveCount(0);
  });

  test("BUG-21: an ADMIN still sees every control", async ({ page, context, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace } = await emulator.workspace("Mine", alice);
    await signIn(context, emulator, alice.$id);
    await page.goto(`/workspaces/${workspace.$id}/settings`);
    await expect(page.getByRole("button", { name: "Delete Workspace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset invite link" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save Changes" })).toBeVisible();
  });
});
