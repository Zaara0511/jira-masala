import type { Page } from "@playwright/test";

import { APP_URL } from "./e2e-env";
import { expect, test } from "./fixtures";

/**
 * Google sign-in, end to end, through the real server action and callback.
 * The provider is the emulator's simulated OAuth page, served from
 * 127.0.0.1 (a different site from the app on localhost), so the return
 * trip is cross-site exactly as with Appwrite and Google.
 *
 * This does NOT exercise real Google or real Appwrite.
 */

/** Every top-level URL the browser visits, to prove it never leaves the app or the provider. */
function trackNavigations(page: Page) {
  const urls: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) urls.push(frame.url());
  });
  return urls;
}

const appOrigin = new URL(APP_URL).origin;

test.describe("Google sign-in (OAuth)", () => {
  test("returns to the protected page the user asked for, signed in, and stays signed in", async ({ page, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace } = await emulator.workspace("Alice's team", alice);
    await emulator.oauthUser(alice.$id);
    const visited = trackNavigations(page);

    // Signed out: the protected page sends us to sign-in with ?next=.
    await page.goto(`/workspaces/${workspace.$id}/tasks`);
    await expect(page).toHaveURL(/\/sign-in\?next=/);

    await page.getByRole("button", { name: /Login with Google/i }).click();
    await expect(page.getByRole("heading", { name: /Sign in with google/i })).toBeVisible();

    // The success and failure URLs sent to Appwrite use the public app origin.
    const [request] = await emulator.oauthRequests();
    expect(request).toEqual({
      provider: "google",
      success: `${appOrigin}/oauth`,
      failure: `${appOrigin}/sign-in?error=oauth`,
    });

    await page.getByRole("link", { name: "Continue" }).click();

    await expect(page).toHaveURL(`${appOrigin}/workspaces/${workspace.$id}/tasks`);
    await expect(page.getByRole("heading", { level: 1, name: "My Stories" })).toBeVisible();

    // Session persists across a reload and a fresh navigation.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "My Stories" })).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`/workspaces/${workspace.$id}`));

    // Never anywhere else: no localhost:10000, no other origin.
    const origins = new Set(visited.filter((u) => u.startsWith("http")).map((u) => new URL(u).origin));
    for (const origin of Array.from(origins)) {
      expect([appOrigin, "http://127.0.0.1:4010"]).toContain(origin);
    }
    expect(visited.some((u) => u.includes(":10000"))).toBe(false);
  });

  test("a new Google user without a workspace lands in the app, not back on sign-in", async ({ page, emulator }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: /Login with Google/i }).click();
    await page.getByRole("link", { name: "Continue" }).click();
    await expect(page).toHaveURL(`${appOrigin}/workspaces/create`);
    expect((await emulator.oauthRequests())).toHaveLength(1);
  });

  test("cancelling at Google shows a clear error on the sign-in page", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: /Login with Google/i }).click();
    await page.getByRole("link", { name: "Cancel" }).click();
    // Appwrite writes its own error details onto the failure URL.
    await expect(page).toHaveURL(/\/sign-in\?error=/);
    await expect(page.getByRole("alert").filter({ hasText: "Sign-in with Google or GitHub did not complete" })).toBeVisible();
    // The provider's raw text is never echoed into the page.
    await expect(page.getByText("The user cancelled the sign-in.")).toHaveCount(0);
  });

  test("an unsafe ?next= is ignored: the user lands inside the app", async ({ page, emulator }) => {
    const alice = await emulator.user("Alice");
    const { workspace } = await emulator.workspace("Alice's team", alice);
    await emulator.oauthUser(alice.$id);

    for (const bad of ["//evil.example/steal", "https://evil.example", "/\\evil.example"]) {
      await page.context().clearCookies();
      await page.goto(`/sign-in?next=${encodeURIComponent(bad)}`);
      await page.getByRole("button", { name: /Login with Google/i }).click();
      await page.getByRole("link", { name: "Continue" }).click();
      await expect(page).toHaveURL(new RegExp(`^${appOrigin}/workspaces/${workspace.$id}`));
    }
  });

  test("the callback never redirects to the server's own address, even when the proxy says localhost:10000", async ({ request }) => {
    const res = await request.get("/oauth?userId=x&secret=y", {
      maxRedirects: 0,
      headers: { "x-forwarded-proto": "https", "x-forwarded-host": "localhost:10000" },
    });
    expect(res.status()).toBe(303);
    expect(res.headers()["location"]).toBe("/sign-in?error=oauth");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  });

  test("a successful callback finishes on a first-party page with no absolute redirect", async ({ request, emulator }) => {
    const alice = await emulator.user("Alice");
    await emulator.oauthUser(alice.$id);
    // Drive the provider directly to obtain a real one-time token.
    const start = await request.get(`${new URL(APP_URL).origin}/sign-in`);
    expect(start.ok()).toBe(true);
    const authorize = await request.get(`http://127.0.0.1:4010/v1/account/tokens/oauth2/google?project=test-project&success=${encodeURIComponent(`${appOrigin}/oauth`)}&failure=${encodeURIComponent(`${appOrigin}/sign-in?error=oauth`)}`, { maxRedirects: 0 });
    const consent = authorize.headers()["location"];
    const approve = await request.get(consent.replace("/consent", "/approve"), { maxRedirects: 0 });
    const callback = new URL(approve.headers()["location"]);
    expect(callback.origin).toBe(appOrigin);

    const res = await request.get(`${callback.pathname}${callback.search}`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["location"]).toBeUndefined();
    expect(await res.text()).toContain('<meta http-equiv="refresh" content="0;url=/">');
    expect(res.headers()["set-cookie"]).toMatch(/cwa-jira-clone-session=.+HttpOnly/i);
  });

  test("Appwrite rejects a success URL on an unregistered host (the platform check is simulated)", async ({ page, emulator }) => {
    // If the app built its URLs from the wrong host, sign-in would fail here
    // instead of silently redirecting somewhere else.
    await emulator.oauthUser(null, ["jira-masala.example"]);
    await page.goto("/sign-in");
    await page.getByRole("button", { name: /Login with Google/i }).click();
    await expect(page.getByText(/Unable to sign in with Google/)).toBeVisible();
    expect(await emulator.oauthRequests()).toHaveLength(0);
  });
});
