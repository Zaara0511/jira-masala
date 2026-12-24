import { expect, seedAlice, test } from "./fixtures";

/**
 * Home's five stat cards on phones: every label is shown in full (no
 * ellipsis, nothing clipped) at 320, 360 and 390 px, in all five themes.
 */
const LABELS = ["Total stories", "Assigned Stories", "Completed Stories", "Overdue Stories", "Incomplete Stories"];
const THEMES = ["original", "sweet-shop", "garden-journal", "scrapbook-archive", "creative-studio"];

test("stat labels are never cut off on phones, in any theme", async ({ page, context, emulator }) => {
  const { workspace, member, project } = await seedAlice(emulator, context);
  // Big numbers and trends make the cards as crowded as they get.
  for (let i = 0; i < 12; i++) {
    await emulator.task({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, name: `Story ${i}`, status: i % 3 === 0 ? "DONE" : "TODO", dueDate: i % 2 ? "2020-01-01T00:00:00.000Z" : "2030-01-01T00:00:00.000Z" });
  }
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of THEMES) {
      await page.goto(`/workspaces/${workspace.$id}`);
      await page.evaluate((t) => localStorage.setItem("jm-theme", t), theme);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const strip = page.locator("[data-stat-strip]");
      await expect(strip).toBeVisible();
      for (const label of LABELS) {
        const text = strip.getByRole("group", { name: label }).getByText(label, { exact: true });
        await expect(text, `${theme} @${width}: ${label}`).toBeVisible();
        const fit = await text.evaluate((el) => {
          const card = el.closest("[role=group]")!.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            notClipped: el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
            noEllipsis: style.textOverflow !== "ellipsis",
            insideCard: r.left >= card.left - 1 && r.right <= card.right + 1,
          };
        });
        expect(fit, `${theme} @${width}px: "${label}" is cut off`).toEqual({ notClipped: true, noEllipsis: true, insideCard: true });
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${theme} @${width}px: page wider than the screen`).toBeLessThanOrEqual(0);
    }
  }
});
