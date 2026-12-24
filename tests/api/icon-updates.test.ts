import { describe, expect, it } from "vitest";

import { call, emulator, seedTwoWorkspaces, useEmulator } from "../support/api";

useEmulator();

const PNG = () => {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new File([bytes], "icon.png", { type: "image/png" });
};
const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const bucketUrl = (id: string) =>
  `http://appwrite.test/v1/storage/buckets/images/files/${id}/view?project=test-project`;

/** Give a workspace and a project an icon that really exists in the bucket. */
function seedIcons() {
  const fx = seedTwoWorkspaces();
  emulator.files.set("old-icon", { $id: "old-icon", bucketId: "images", name: "icon.png", mimeType: "image/png", sizeOriginal: 64, bytes: new Uint8Array(64) });
  emulator.collection("workspaces").get(fx.a.workspace.$id)!.imageUrl = bucketUrl("old-icon");
  emulator.collection("projects").get(fx.projectA.$id)!.imageUrl = bucketUrl("old-icon");
  return fx;
}

describe("Icon regression: the API keeps, removes and replaces icons as asked", () => {
  it("rename workspace with an existing icon → icon remains", async () => {
    const { alice, a } = seedIcons();
    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ name: "Renamed" }) });
    expect(res.status).toBe(200);
    const ws = emulator.collection("workspaces").get(a.workspace.$id)!;
    expect(ws.name).toBe("Renamed");
    expect(ws.imageUrl).toBe(bucketUrl("old-icon"));
  });

  it("rename project with an existing icon → icon remains", async () => {
    const { alice, projectA } = seedIcons();
    const res = await call(`/api/projects/${projectA.$id}`, { method: "PATCH", session: alice.session, form: form({ name: "Renamed" }) });
    expect(res.status).toBe(200);
    const p = emulator.collection("projects").get(projectA.$id)!;
    expect(p.name).toBe("Renamed");
    expect(p.imageUrl).toBe(bucketUrl("old-icon"));
  });

  it("resending the current icon URL also keeps it", async () => {
    const { alice, a } = seedIcons();
    await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ name: "X", image: bucketUrl("old-icon") }) });
    expect(emulator.collection("workspaces").get(a.workspace.$id)!.imageUrl).toBe(bucketUrl("old-icon"));
  });

  it("explicitly remove an icon → icon is removed (workspace and project)", async () => {
    const { alice, a, projectA } = seedIcons();
    expect((await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: "" }) })).status).toBe(200);
    expect(emulator.collection("workspaces").get(a.workspace.$id)!.imageUrl).toBe("");
    expect((await call(`/api/projects/${projectA.$id}`, { method: "PATCH", session: alice.session, form: form({ image: "" }) })).status).toBe(200);
    expect(emulator.collection("projects").get(projectA.$id)!.imageUrl).toBe("");
  });

  it("upload a new icon → new icon is saved (workspace and project)", async () => {
    const { alice, a, projectA } = seedIcons();
    const ws = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: PNG() }) });
    expect(ws.status).toBe(200);
    const wsUrl = emulator.collection("workspaces").get(a.workspace.$id)!.imageUrl as string;
    expect(wsUrl).not.toBe(bucketUrl("old-icon"));
    expect(emulator.files.has(wsUrl.split("/files/")[1].split("/")[0])).toBe(true);

    await call(`/api/projects/${projectA.$id}`, { method: "PATCH", session: alice.session, form: form({ image: PNG() }) });
    expect(emulator.collection("projects").get(projectA.$id)!.imageUrl).not.toBe(bucketUrl("old-icon"));
  });
});
