import type { Page } from "@playwright/test";

import { APP_URL } from "./e2e-env";
import { expect, seedAlice, test } from "./fixtures";

/**
 * The public homepage and its in-browser demo. The demo uses sample data
 * only: no account, no API, no AI. Theme previews are never saved.
 */

const html = (page: Page) => page.locator("html");
const demo = (page: Page) => page.locator("[data-demo-live]");
const savedTheme = (page: Page) => page.evaluate(() => localStorage.getItem("jm-theme"));

/** Pick a theme in the demo's preview switcher. */
const pickTheme = (page: Page, name: string) => page.locator(`[data-demo-themes] label[title="${name}"]`).click();

async function openDemo(page: Page) {
  await page.goto("/");
  await expect(demo(page)).toBeVisible();
}

/** Drag with the keyboard (the library's own controls): Space, arrows, Space. */
async function keyboardMove(page: Page, storyId: string, right: number) {
  const card = page.locator(`[data-demo-card="${storyId}"]`);
  await card.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  for (let i = 0; i < right; i++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
  }
  await page.keyboard.press("Space");
}

test.describe("Public homepage", () => {
  test("the footer says the site is not affiliated with Atlassian", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("contentinfo")).toContainText("Not affiliated with Atlassian.");
  });

  test("signed-out visitors see the homepage at /, with title, description and social preview", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveURL(`${APP_URL}/`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Turn an idea into a story\. Know what to do next\./);
    await expect(page).toHaveTitle(/Jira Masala/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Try the demo/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`^${APP_URL}/opengraph-image\\.png`));
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", /Jira Masala homepage/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(page.getByRole("link", { name: "Get started" }).first()).toHaveAttribute("href", "/sign-up");
    await expect(page.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/sign-in");
  });

  test("the social preview image is served to signed-out crawlers", async ({ page, request }) => {
    await page.goto("/");
    const url = await page.locator('meta[property="og:image"]').getAttribute("content");
    const res = await request.get(url!, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    const body = await res.body();
    expect(body.length).toBeLessThan(300 * 1024);
    expect(body.readUInt32BE(16)).toBe(1200); // PNG width
    expect(body.readUInt32BE(20)).toBe(630); // PNG height
  });

  test("other pages still require sign-in", async ({ request }) => {
    for (const path of ["/demo", "/workspaces/some-id", "/workspaces/create", "/opengraph-image"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(307);
      expect(res.headers()["location"], path).toMatch(/^\/sign-in\?next=/);
    }
  });

  test("an expired session shows the homepage, not a redirect loop", async ({ page, context }) => {
    await context.addCookies([
      { name: "cwa-jira-clone-session", value: "expired-session", url: APP_URL, httpOnly: true, sameSite: "Strict", secure: true },
    ]);
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveURL(`${APP_URL}/`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("signed-in users still go straight to their workspace", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`/workspaces/${workspace.$id}$`));
  });

  test("is readable before the demo code loads: the static board preview and sign-up link", async ({ page }) => {
    // Hold the demo chunk back: everything below must already be on the page.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route(/home-demo/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[data-demo-preview]")).toBeVisible();
    await expect(page.locator("[data-demo-preview]").getByText("Fix coupon codes at checkout").first()).toBeVisible();
    await expect(page.locator("[data-demo-preview]").getByText("Loading the demo…")).toBeVisible();
    await expect(page.getByText("Demo: nothing is saved")).toBeVisible();
    await expect(page.getByRole("link", { name: "Get started" }).first()).toHaveAttribute("href", "/sign-up");
    release();
    await expect(demo(page)).toBeVisible();
  });

  test("if the demo cannot load, a short message shows and sign-up still works", async ({ page }) => {
    await page.route(/home-demo/, (route) => route.abort());
    await page.goto("/");
    await expect(page.locator("[data-demo-failed]")).toHaveAttribute("role", "alert");
    await expect(page.locator("[data-demo-failed]")).toContainText("The live demo couldn't load");
    await expect(page.locator("[data-demo-preview]")).toBeVisible();
    await page.getByRole("banner").getByRole("link", { name: "Get started" }).click();
    await expect(page).toHaveURL(/\/sign-up$/);
  });
});

test.describe("Homepage demo", () => {
  test("drag a card to Done: the best next story and the hint update, with no API calls", async ({ page }) => {
    const api: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) api.push(r.url());
    });
    await openDemo(page);
    await expect(page.getByText("Demo: nothing is saved")).toBeVisible();
    await expect(page.locator("[data-demo-hint]")).toContainText("Try dragging a card to Done");
    await expect(page.locator("[data-best-name]")).toHaveText("Fix coupon codes at checkout");

    // In progress -> In review -> Done: two columns to the right.
    await keyboardMove(page, "s-coupons", 2);
    await expect(page.locator('[data-kanban-column="DONE"] [data-demo-card="s-coupons"]')).toBeVisible();
    await expect(page.locator("[data-best-name]")).toHaveText("Write release notes for 2.4");
    await expect(page.locator("[data-demo-hint]")).toContainText("Now create a story");
    expect(api).toEqual([]);
  });

  test("the Move menu moves a card without dragging, and unblocks dependent work", async ({ page }) => {
    await openDemo(page);
    const applePay = page.locator('[data-demo-card="s-applepay"]');
    await expect(applePay.getByText("Blocked")).toBeVisible();
    await page.getByRole("button", { name: "Move Update the payment SDK", exact: true }).click();
    await page.getByRole("menuitem", { name: "Done" }).click();
    await expect(page.locator('[data-kanban-column="DONE"] [data-demo-card="s-sdk"]')).toBeVisible();
    await expect(applePay.getByText("Blocked")).toHaveCount(0);
  });

  test("create a story with an example idea: Quick fill fills the form, the card is added", async ({ page }) => {
    await openDemo(page);
    await expect(page.getByText(/This demo uses Quick fill/)).toBeVisible();
    await expect(page.getByText(/Real AI Auto-fill.*comes with an account/)).toBeVisible();

    await page.getByRole("button", { name: /^Urgent: checkout crashes on iPhone/ }).click();
    const form = page.locator("[data-demo-draft]");
    await expect(form.getByLabel(/Title/)).toHaveValue("Checkout crashes on iPhone");
    await expect(form.getByLabel(/Priority/)).toHaveValue("URGENT");
    await expect(form.getByLabel(/Assignee/)).toHaveValue("m-asha");
    await expect(form.getByLabel(/Project/)).toHaveValue("p-checkout");
    await form.getByRole("button", { name: "Add to board" }).click();

    await expect(page.locator('[data-kanban-column="TODO"]').getByText("Checkout crashes on iPhone")).toBeVisible();
    await expect(page.locator("[data-demo-hint]")).toContainText("pick a theme");
    // Assigned to Asha, so Home's plan includes it (best next or also pending).
    await expect(page.locator("[data-demo-best]")).toContainText("Checkout crashes on iPhone");
  });

  test("visitor text is shown as plain text and limited in length", async ({ page }) => {
    await openDemo(page);
    const idea = page.getByLabel("Your idea");
    await expect(idea).toHaveAttribute("maxlength", "200");
    await idea.fill('<img src=x onerror="window.__xss=1"> Fix the login page');
    await page.getByRole("button", { name: "Auto-fill" }).click();
    await page.locator("[data-demo-draft]").getByRole("button", { name: "Add to board" }).click();
    await expect(page.locator('[data-kanban-column="TODO"]').getByText('<img src=x onerror="window.__xss=1"> Fix the login page')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.locator("[data-demo-live] img[src='x']")).toHaveCount(0);
  });

  test("Reset restores the sample board and ends a theme preview", async ({ page }) => {
    await openDemo(page);
    await page.getByRole("button", { name: /^Add dark mode/ }).click();
    await page.locator("[data-demo-draft]").getByRole("button", { name: "Add to board" }).click();
    await pickTheme(page, "Sweet Shop");
    await expect(html(page)).toHaveAttribute("data-theme", "sweet-shop");
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.locator("[data-demo-board]").getByText("Add dark mode to the Mobile app")).toHaveCount(0);
    await expect(html(page)).toHaveAttribute("data-theme", "original");
  });
});

test.describe("Homepage theme preview never changes the saved theme", () => {
  const withSaved = (page: Page, theme: string) => page.addInitScript((t) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("jm-theme", t);
      sessionStorage.setItem("seeded", "1");
    }
  }, theme);

  test("all five themes can be previewed; nothing is saved", async ({ page }) => {
    await withSaved(page, "garden-journal");
    await openDemo(page);
    await expect(html(page)).toHaveAttribute("data-theme", "garden-journal");
    for (const [name, id] of [
      ["Original", "original"],
      ["Sweet Shop", "sweet-shop"],
      ["Scrapbook Archive", "scrapbook-archive"],
      ["Creative Studio", "creative-studio"],
      ["Garden Journal", "garden-journal"],
    ]) {
      await pickTheme(page, name);
      await expect(html(page)).toHaveAttribute("data-theme", id);
      expect(await savedTheme(page)).toBe("garden-journal");
    }
  });

  test("clicking Log in restores the saved theme", async ({ page }) => {
    await withSaved(page, "garden-journal");
    await openDemo(page);
    await pickTheme(page, "Sweet Shop");
    await expect(html(page)).toHaveAttribute("data-theme", "sweet-shop");
    await page.getByRole("link", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(html(page)).toHaveAttribute("data-theme", "garden-journal");
    expect(await savedTheme(page)).toBe("garden-journal");
  });

  test("clicking Get started restores the saved theme (Original when nothing is saved)", async ({ page }) => {
    await openDemo(page);
    await pickTheme(page, "Creative Studio");
    await expect(html(page)).toHaveAttribute("data-theme", "creative-studio");
    await page.getByRole("banner").getByRole("link", { name: "Get started" }).click();
    await expect(page).toHaveURL(/\/sign-up$/);
    await expect(html(page)).toHaveAttribute("data-theme", "original");
    expect(await savedTheme(page)).toBeNull();
  });

  test("browser Back restores the saved theme", async ({ page }) => {
    await withSaved(page, "scrapbook-archive");
    await openDemo(page);
    await page.getByRole("link", { name: "Try the demo" }).click();
    await expect(page).toHaveURL(/#demo$/);
    await pickTheme(page, "Sweet Shop");
    await expect(html(page)).toHaveAttribute("data-theme", "sweet-shop");
    await page.goBack();
    await expect(html(page)).toHaveAttribute("data-theme", "scrapbook-archive");
  });

  test("Back from sign-in to the homepage shows the saved theme", async ({ page }) => {
    await withSaved(page, "garden-journal");
    await openDemo(page);
    await pickTheme(page, "Sweet Shop");
    await page.getByRole("link", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goBack();
    await expect(page).toHaveURL(`${APP_URL}/`);
    await expect(html(page)).toHaveAttribute("data-theme", "garden-journal");
  });

  test("a theme change in another tab ends the preview and shows the new saved theme", async ({ page, context }) => {
    await openDemo(page);
    await pickTheme(page, "Sweet Shop");
    await expect(html(page)).toHaveAttribute("data-theme", "sweet-shop");
    const other = await context.newPage();
    await other.goto("/privacy");
    await other.evaluate(() => localStorage.setItem("jm-theme", "creative-studio"));
    await expect(html(page)).toHaveAttribute("data-theme", "creative-studio");
    await expect(page.locator("[data-demo-themes] input[value='creative-studio']")).toBeChecked();
    await other.close();
  });
});

test.describe("Homepage on mobile, with reduced motion", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("no sideways page scroll; the board scrolls inside its frame; Move menu works", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDemo(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Move Write release notes for 2.4", exact: true }).click();
    await page.getByRole("menuitem", { name: "In progress" }).click();
    await expect(page.locator('[data-kanban-column="IN_PROGRESS"] [data-demo-card="s-notes"]')).toBeAttached();
    await page.getByRole("button", { name: "Hide hint" }).click();
    await expect(page.locator("[data-demo-hint]")).toHaveCount(0);
  });
});
