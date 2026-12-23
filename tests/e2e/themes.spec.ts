import type { Page } from "@playwright/test";

import { expect, seedAlice, signIn, test } from "./fixtures";

/**
 * Optional artistic themes (docs/themes-plan.md). Original must be unchanged;
 * a theme applies before first paint, persists, never mixes with Original's
 * dark palette, and reaches portals (menus, dialogs, drawers, toasts).
 */

const SWEET_BG = "rgb(255, 248, 238)"; // #FFF8EE
const SWEET_INK = "rgb(74, 14, 28)"; // #4A0E1C
const WHITE = "rgb(255, 255, 255)";

const saved = (page: Page, values: Record<string, string>) =>
  page.addInitScript((v) => {
    for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
  }, values);

const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe("Artistic themes", () => {
  test("Original is the default: no saved theme, no artwork, Themes button in the sidebar", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    await expect(page.locator("html")).toHaveAttribute("data-decor", "full");
    expect(await bodyBg(page)).toBe(WHITE);
    await expect(page.getByRole("complementary").getByRole("button", { name: "Themes" })).toBeVisible();
    await expect(page.locator("[data-theme-art]")).toHaveCount(0);
  });

  test("picking a theme applies it at once without a reload, marks it Active and saves it", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));

    await page.getByRole("complementary").getByRole("button", { name: "Themes" }).click();
    const panel = page.getByRole("dialog", { name: "Themes" });
    await expect(panel).toBeVisible();
    for (const name of ["Original", "Sweet Shop", "Garden Journal", "Scrapbook Archive", "Creative Studio"]) {
      await expect(panel.getByRole("radio", { name: new RegExp(name) })).toBeEnabled();
    }
    await expect(panel.getByRole("radio", { name: /Original/ })).toBeChecked();

    await panel.getByText("Sweet Shop", { exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sweet-shop");
    await expect(panel.getByRole("radio", { name: /Sweet Shop/ })).toBeChecked();
    await expect(panel.getByText("Active")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("jm-theme"))).toBe("sweet-shop");
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
    await expect.poll(() => bodyBg(page)).toBe(SWEET_BG);

    // The picker itself is in a portal and follows the theme (its colours animate briefly).
    await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).color)).toBe(SWEET_INK);

    await panel.getByRole("button", { name: "Back to Original" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    await expect.poll(() => bodyBg(page)).toBe(WHITE);
  });

  test("the picker works from the keyboard", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("complementary").getByRole("button", { name: "Themes" }).focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "Themes" });
    await panel.getByRole("radio", { name: /Original/ }).focus();
    await page.keyboard.press("ArrowDown"); // radio group: next enabled option
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sweet-shop");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("the saved theme is applied before the page body exists (no flash)", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (document.body) {
          (window as unknown as { __themeAtBody: string | null }).__themeAtBody = document.documentElement.getAttribute("data-theme");
          observer.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(`/workspaces/${workspace.$id}`);
    expect(await page.evaluate(() => (window as unknown as { __themeAtBody: string | null }).__themeAtBody)).toBe("sweet-shop");
  });

  test("an invalid saved theme falls back to Original", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "<script>", "jm-decor": "loud" });
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
    await expect(page.locator("html")).toHaveAttribute("data-decor", "full");
  });

  test("every theme can be chosen in turn, at any time, and each has its own look", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("complementary").getByRole("button", { name: "Themes" }).click();
    const panel = page.getByRole("dialog", { name: "Themes" });
    const expected: Array<[string, string, string, string]> = [
      ["Sweet Shop", "sweet-shop", "rgb(255, 248, 238)", "light"],
      ["Garden Journal", "garden-journal", "rgb(246, 241, 230)", "light"],
      ["Scrapbook Archive", "scrapbook-archive", "rgb(23, 22, 20)", "dark"],
      ["Creative Studio", "creative-studio", "rgb(251, 243, 220)", "light"],
      ["Original", "original", WHITE, "light"],
    ];
    for (const [name, id, bg, scheme] of expected) {
      await panel.getByText(name, { exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", id);
      await expect.poll(() => bodyBg(page)).toBe(bg);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(scheme);
      if (id !== "original") await expect(page.locator('[data-theme-art="sidebar-foot"] svg')).toBeVisible();
    }
  });

  test("Scrapbook Archive is always dark, even with Light saved", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "scrapbook-archive", theme: "light" });
    await page.goto(`/workspaces/${workspace.$id}`);
    expect(await bodyBg(page)).toBe("rgb(23, 22, 20)");
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe("rgb(243, 234, 215)");
    // One theme control: no Light / Dark / System in the account menu, and none
    // in the picker while an artistic theme (with its fixed mode) is active.
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
    await page.getByRole("menuitem", { name: /Themes/ }).click();
    const picker = page.getByRole("dialog", { name: "Themes" });
    await expect(picker.getByRole("radio", { name: "Scrapbook Archive" })).toBeChecked();
    await expect(picker.getByRole("group", { name: "Light or dark" })).toHaveCount(0);
    await picker.getByText("Original", { exact: true }).click();
    await expect(picker.getByRole("group", { name: "Light or dark" })).toBeVisible();
  });

  test("Original's Light / Dark / System lives in the picker, not the account menu", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("button", { name: "Account menu" }).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitemradio")).toHaveCount(0);
    await expect(menu.getByText("Light and Dark apply to the Original theme", { exact: false })).toHaveCount(0);
    await expect(menu.getByRole("menuitem", { name: /Themes/ })).toHaveCount(1);
    await menu.getByRole("menuitem", { name: /Themes/ }).click();
    const picker = page.getByRole("dialog", { name: "Themes" });
    await picker.getByRole("group", { name: "Light or dark" }).getByText("Dark", { exact: true }).click();
    await expect(picker.getByRole("radio", { name: "Dark", exact: true })).toBeChecked();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await bodyBg(page)).toBe("rgb(10, 10, 10)");
    await picker.getByRole("group", { name: "Light or dark" }).getByText("System", { exact: true }).click();
    await expect(picker.getByRole("radio", { name: "System", exact: true })).toBeChecked();
    await picker.getByRole("group", { name: "Light or dark" }).getByText("Light", { exact: true }).click();
    await expect(picker.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
    expect(await bodyBg(page)).toBe(WHITE);
  });

  test("Settings → Appearance → Themes offers the same picker", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}/settings`);
    const appearance = page.locator("#appearance");
    await expect(appearance.getByText("Appearance", { exact: true })).toBeVisible();
    await expect(appearance.getByRole("heading", { name: "Themes" })).toBeVisible();
    await appearance.getByText("Creative Studio", { exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "creative-studio");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "creative-studio");
    await page.locator("#appearance").getByRole("button", { name: "Back to Original" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "original");
  });

  test("Dark saved + a light theme: no dark variables, dark utilities or dark color-scheme leak through", async ({ page, context, emulator }) => {
    const { workspace, member, project } = await seedAlice(emulator, context);
    const task = await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Badge check" });
    await emulator.update("tasks", task.$id, { priority: "URGENT" });
    await saved(page, { "jm-theme": "sweet-shop", theme: "dark" });
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("html")).toHaveClass(/dark/); // next-themes still records Dark for Original
    expect(await bodyBg(page)).toBe(SWEET_BG);
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe(SWEET_INK);
    // next-themes writes color-scheme inline on <html>; the theme's own wins.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");
    // A badge with dark: utilities gets the theme's colours, not the dark ones.
    const badge = page.locator('[data-priority="URGENT"]').first();
    expect(await badge.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 217, 214)"); // #FFD9D6
  });

  test("Original keeps its Light and Dark modes", async ({ page, context, emulator }) => {
    const { workspace } = await seedAlice(emulator, context);
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.evaluate(() => localStorage.setItem("theme", "dark"));
    await page.reload();
    expect(await bodyBg(page)).toBe("rgb(10, 10, 10)");
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    expect(await bodyBg(page)).toBe(WHITE);
  });

  test("the theme persists across refresh, log out and log back in", async ({ page, context, emulator }) => {
    const { alice, workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sweet-shop");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await page.waitForURL(/sign-in/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sweet-shop");
    expect(await page.locator("[data-auth-shell]").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(SWEET_BG);
    await signIn(context, emulator, alice.$id);
    await page.goto(`/workspaces/${workspace.$id}`);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sweet-shop");
  });

  test("menus, dialogs and toasts in portals pick up the theme", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}`);

    await page.getByRole("button", { name: "Account menu" }).click();
    const menu = page.getByRole("menu");
    expect(await menu.evaluate((el) => getComputedStyle(el).color)).toBe(SWEET_INK);
    await expect(menu.getByRole("menuitem", { name: /Themes/ })).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: "Edit Project" }).click();
    await page.waitForURL(/settings/);
    await page.getByRole("textbox", { name: /project name/i }).fill("Project A2");
    await page.getByRole("button", { name: "Save Changes" }).click();
    const toast = page.locator("[data-sonner-toast]").first();
    await expect(toast).toBeVisible();
    expect(await toast.evaluate((el) => getComputedStyle(el).color)).toBe(SWEET_INK);

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?create-task=true`);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(SWEET_BG);
  });

  test("on mobile the picker is a bottom sheet in the theme", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}`);
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: "Themes" }).click();
    const sheet = page.getByRole("dialog", { name: "Themes" });
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(SWEET_BG);
    // Anchored to the bottom once its slide-up has finished.
    await expect.poll(async () => {
      const box = (await sheet.boundingBox())!;
      return Math.round(box.y + box.height);
    }).toBe(812);
  });

  test("Kanban drag and drop still works in Sweet Shop, and the draggable is never transformed by the theme", async ({ page, context, emulator }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    const { workspace, member, project } = await seedAlice(emulator, context);
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: "Move me", status: "TODO" });
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=kanban`);
    const card = page.locator("[data-rfd-draggable-id]").filter({ hasText: "Move me" });
    await card.hover();
    await page.waitForTimeout(300);
    expect(await card.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
    expect(await card.locator("[data-story-card]").evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");

    // The themed "done" moment lives under 700 ms: note it the moment it appears.
    await page.evaluate(() => {
      const w = window as unknown as { __celebrated?: boolean };
      new MutationObserver(() => {
        if (document.querySelector(".jm-celebrate")) w.__celebrated = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    const status = async () => (await emulator.all("tasks")).find((t) => t.name === "Move me")?.status;
    // A drag that starts while the board is still settling can be ignored
    // (seen 1 run in 3, the card stayed in Todo): drag again until it lands.
    await expect(async () => {
      if ((await status()) !== "DONE") {
        const box = (await card.boundingBox())!;
        const target = (await page.locator("[data-rfd-droppable-id=DONE]").boundingBox())!;
        await page.mouse.move(box.x + 10, box.y + 5);
        await page.mouse.down();
        await page.mouse.move(box.x + 14, box.y + 8);
        for (let i = 1; i <= 15; i++) await page.mouse.move(box.x + 10 + ((target.x - box.x) * i) / 15, box.y + 20);
        await page.mouse.up();
      }
      await expect.poll(status, { timeout: 2_000 }).toBe("DONE");
    }).toPass({ timeout: 15_000 });
    expect(await page.evaluate(() => (window as unknown as { __celebrated?: boolean }).__celebrated)).toBe(true);
    await expect(page.locator(".jm-celebrate")).toHaveCount(0, { timeout: 2000 });
  });

  test("Decorations: Minimal keeps the empty-state scene only; Off removes all artwork", async ({ page, context, emulator }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}?task-view=table`);
    await expect(page.locator('[data-theme-art="header"]')).toHaveCount(1);
    await expect(page.locator('[data-theme-art="sidebar-foot"]')).toHaveCount(1);
    await expect(page.locator('[data-theme-art="empty"]')).toHaveCount(1);

    await page.getByRole("complementary").getByRole("button", { name: "Themes" }).click();
    const panel = page.getByRole("dialog", { name: "Themes" });
    await panel.getByText("Minimal", { exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-decor", "minimal");
    await expect(page.locator('[data-theme-art="header"]')).toHaveCount(0);
    await expect(page.locator('[data-theme-art="empty"]')).toHaveCount(1);

    await panel.getByText("Off", { exact: true }).click();
    await expect(page.locator("[data-theme-art]")).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toBe("none");
  });

  test("with reduced motion, artwork does not animate", async ({ page, context, emulator }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { workspace } = await seedAlice(emulator, context);
    await saved(page, { "jm-theme": "sweet-shop" });
    await page.goto(`/workspaces/${workspace.$id}`);
    const art = page.locator('[data-theme-art="sidebar-foot"] svg');
    await expect(art).toBeVisible();
    expect(await art.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  });
});
