import type { APIRequestContext } from "@playwright/test";

import { EMULATOR_URL } from "./e2e-env";
import { expect, seedAlice, test } from "./fixtures";

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(56).fill(0)]);

/** Upload a real file into the emulator bucket and return its view URL. */
async function uploadIcon(request: APIRequestContext) {
  const res = await request.post(`${EMULATOR_URL}/storage/buckets/images/files`, {
    headers: { "X-Appwrite-Key": "test-api-key", "X-Appwrite-Project": "test-project" },
    multipart: { fileId: "unique()", file: { name: "icon.png", mimeType: "image/png", buffer: PNG_BYTES } },
  });
  const { $id } = (await res.json()) as { $id: string };
  return `${EMULATOR_URL}/storage/buckets/images/files/${$id}/view?project=test-project`;
}

test.describe("Icon regression: edit forms keep, remove and replace icons", () => {
  test("renaming a workspace keeps its icon", async ({ page, context, emulator, request }) => {
    const { workspace } = await seedAlice(emulator, context);
    const icon = await uploadIcon(request);
    await emulator.update("workspaces", workspace.$id, { imageUrl: icon });

    await page.goto(`/workspaces/${workspace.$id}/settings`);
    await page.getByLabel("Workspace Name").fill("Renamed workspace");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Workspace updated")).toBeVisible();

    const saved = (await emulator.all("workspaces")).find((w) => w.$id === workspace.$id)!;
    expect(saved.name).toBe("Renamed workspace");
    expect(saved.imageUrl).toBe(icon);
  });

  test("renaming a project keeps its icon", async ({ page, context, emulator, request }) => {
    const { workspace, project } = await seedAlice(emulator, context);
    const icon = await uploadIcon(request);
    await emulator.update("projects", project.$id, { imageUrl: icon });

    await page.goto(`/workspaces/${workspace.$id}/projects/${project.$id}/settings`);
    await page.getByLabel("Project Name").fill("Renamed project");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Project updated")).toBeVisible();

    const saved = (await emulator.all("projects")).find((p) => p.$id === project.$id)!;
    expect(saved.name).toBe("Renamed project");
    expect(saved.imageUrl).toBe(icon);
  });

  test("Remove Image removes the icon", async ({ page, context, emulator, request }) => {
    const { workspace } = await seedAlice(emulator, context);
    await emulator.update("workspaces", workspace.$id, { imageUrl: await uploadIcon(request) });

    await page.goto(`/workspaces/${workspace.$id}/settings`);
    await page.getByRole("button", { name: "Remove Image" }).click();
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Workspace updated")).toBeVisible();

    const saved = (await emulator.all("workspaces")).find((w) => w.$id === workspace.$id)!;
    expect(saved.imageUrl).toBe("");
  });

  test("uploading a new image replaces the icon", async ({ page, context, emulator, request }) => {
    const { workspace } = await seedAlice(emulator, context);
    const oldIcon = await uploadIcon(request);
    await emulator.update("workspaces", workspace.$id, { imageUrl: oldIcon });

    await page.goto(`/workspaces/${workspace.$id}/settings`);
    // Remove the old one, then pick a new file through the hidden input.
    await page.getByRole("button", { name: "Remove Image" }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG_BYTES });
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Workspace updated")).toBeVisible();

    const saved = (await emulator.all("workspaces")).find((w) => w.$id === workspace.$id)!;
    expect(saved.imageUrl).not.toBe(oldIcon);
    expect(String(saved.imageUrl)).toContain("/storage/buckets/images/files/");
    expect((await emulator.files()).length).toBe(2);
  });
});
