import { describe, expect, it } from "vitest";

import { call, emulator, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set(PNG_HEADER);
  return new File([bytes], "icon.png", { type: "image/png" });
};

const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe("BUG-16: workspace and project icon uploads are validated", () => {
  it("rejects an SVG containing script and stores nothing", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], "x.svg", { type: "image/svg+xml" });

    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: svg }) });
    expect(res.status).toBe(415);
    expect(emulator.files.size).toBe(0);
  });

  it("rejects a text file, including one renamed to .png", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const text = new File(["hello"], "notes.txt", { type: "text/plain" });
    const renamed = new File(["hello world, not an image"], "fake.png", { type: "image/png" });

    expect((await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: text }) })).status).toBe(415);
    expect((await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: renamed }) })).status).toBe(415);
    expect(emulator.files.size).toBe(0);
  });

  it("rejects an image larger than 1 MB", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: png(2 * 1024 * 1024) }) });
    expect(res.status).toBe(413);
    expect(emulator.files.size).toBe(0);
  });

  it("accepts a valid PNG and stores it with the detected type", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image: png() }) });
    expect(res.status).toBe(200);
    const [file] = Array.from(emulator.files.values());
    expect(file.mimeType).toBe("image/png");
    expect(res.body.data.imageUrl).toContain(`/files/${file.$id}/view`);
  });

  it("rejects an arbitrary external or javascript: URL passed as the image string", async () => {
    const { alice, a } = seedTwoWorkspaces();
    for (const image of ["javascript:alert(1)", "https://evil.example/x.png"]) {
      const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: alice.session, form: form({ image }) });
      expect(res.status).toBe(400);
    }
  });

  it("applies the same rules to project create and update", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const svg = new File(["<svg><script/></svg>"], "x.svg", { type: "image/svg+xml" });

    const create = await call("/api/projects", { session: alice.session, form: form({ name: "P", workspaceId: a.workspace.$id, image: svg }) });
    expect(create.status).toBe(415);
    const update = await call(`/api/projects/${projectA.$id}`, { method: "PATCH", session: alice.session, form: form({ image: svg }) });
    expect(update.status).toBe(415);

    const ok = await call("/api/projects", { session: alice.session, form: form({ name: "P", workspaceId: a.workspace.$id, image: png() }) });
    expect(ok.status).toBe(200);
  });

  it("applies the same rules when creating a workspace", async () => {
    const carol = seedUser("Carol");
    const svg = new File(["<svg><script/></svg>"], "x.svg", { type: "image/svg+xml" });
    const res = await call("/api/workspaces", { session: carol.session, form: form({ name: "New", image: svg }) });
    expect(res.status).toBe(415);
    expect(emulator.all("workspaces")).toHaveLength(0);
  });
});

describe("BUG-13: maximum name lengths are enforced by the API", () => {
  it("rejects a 3,000-character story name", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { name: "x".repeat(3000), status: "TODO", dueDate: "2030-01-01", workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id },
    });
    expect(res.status).toBe(400);
  });

  it("rejects over-long project and workspace names", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const project = await call("/api/projects", { session: alice.session, form: form({ name: "x".repeat(2000), workspaceId: a.workspace.$id }) });
    expect(project.status).toBe(400);
    const workspace = await call("/api/workspaces", { session: alice.session, form: form({ name: "x".repeat(1000) }) });
    expect(workspace.status).toBe(400);
  });

  it("rejects over-long sign-up name and password", async () => {
    const res1 = await call("/api/auth/register", { json: { name: "x".repeat(1000), email: "new@example.com", password: "password123" } });
    expect(res1.status).toBe(400);
    const res2 = await call("/api/auth/register", { json: { name: "New", email: "new@example.com", password: "p".repeat(1000) } });
    expect(res2.status).toBe(400);
  });

  it("accepts names at the limit", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { name: "x".repeat(200), status: "TODO", dueDate: "2030-01-01", workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id },
    });
    expect(res.status).toBe(200);
  });
});
