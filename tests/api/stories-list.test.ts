import { describe, expect, it } from "vitest";

import { analyzeProjectHealth } from "@/features/ai/server/project-health";

import { createSessionClientForTest } from "../support/session-client";
import { EmulatorError } from "../emulator/appwrite-emulator";
import { call, emulator, seedTask, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe("Priority is a separate, optional field", () => {
  it("is saved and returned on create and update; NONE clears it", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const base = { workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, status: "TODO", dueDate: day(5) };

    const created = await call("/api/tasks", { session: alice.session, json: { ...base, name: "P", weight: 8, priority: "HIGH" } });
    expect(created.status).toBe(200);
    expect(created.body.data).toMatchObject({ weight: 8, priority: "HIGH" });

    const cleared = await call(`/api/tasks/${created.body.data.$id}`, { method: "PATCH", session: alice.session, json: { priority: "NONE" } });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.priority ?? null).toBeNull();
    expect(cleared.body.data.weight).toBe(8); // the estimate is untouched
  });

  it("stores no priority when none is given (old and new stories agree)", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, status: "TODO", dueDate: day(5), name: "Q", priority: "NONE" },
    });
    expect(res.body.data.priority ?? null).toBeNull();
  });

  it("rejects an unknown priority", async () => {
    const { alice, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { priority: "CRITICAL" } });
    expect(res.status).toBe(400);
  });

  it("saves the story without priority if the Appwrite attribute is not migrated yet", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    let rejected = 0;
    // Simulate a project whose Tasks collection has no `priority` attribute:
    // the first create is rejected the way Appwrite rejects unknown attributes.
    emulator.faults.push((method, path) => {
      if (method === "POST" && path.endsWith("/collections/tasks/documents") && rejected === 0) {
        rejected++;
        return new EmulatorError(400, "document_invalid_structure", 'Invalid document structure: Unknown attribute: "priority"');
      }
      return null;
    });
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, status: "TODO", dueDate: day(5), name: "Old schema", priority: "HIGH", weight: 5 },
    });
    expect(rejected).toBe(1);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: "Old schema", weight: 5 });
    expect(res.body.data.priority).toBeUndefined();
  });
});

describe("Health uses priority for 'high priority' and the estimate for size", () => {
  it("an 8-point story without priority is not high priority; a 1-point Urgent story is", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const big = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Big", weight: 8 });
    const urgent = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Urgent", weight: 1 });
    emulator.collection("tasks").get(urgent.$id)!.priority = "URGENT";
    const health = await analyzeProjectHealth(createSessionClientForTest(alice.session), a.workspace.$id, projectA.$id);
    expect(health.highPriorityPendingCount).toBe(1);
    const ranked = health.priorityRecommendations.map((r) => r.taskName);
    expect(ranked.indexOf("Urgent")).toBeLessThan(ranked.indexOf("Big"));
    expect(health.priorityRecommendations.find((r) => r.taskName === "Big")).toMatchObject({ estimate: 8, priority: "NONE" });
    expect(big.$id).toBeTruthy();
  });

  it("a DONE story with a past due date is not counted as overdue", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Shipped", status: "DONE", dueDate: `${day(-10)}T00:00:00.000Z` });
    const health = await analyzeProjectHealth(createSessionClientForTest(alice.session), a.workspace.$id, projectA.$id);
    expect(health.overdueTaskCount).toBe(0);
    const analytics = await call(`/api/projects/${projectA.$id}/analytics`, { session: alice.session });
    expect(analytics.body.data.overdueTaskCount).toBe(0);
  });
});

describe("Server-side pagination of GET /api/tasks", () => {
  const seedMany = (n: number) => {
    const ctx = seedTwoWorkspaces();
    for (let i = 0; i < n; i++) {
      seedTask(
        { workspaceId: ctx.a.workspace.$id, projectId: ctx.projectA.$id, assigneeId: ctx.a.member.$id, name: `Story ${String(i).padStart(3, "0")}`, dueDate: `${day(i % 7)}T00:00:00.000Z`, weight: i % 2 ? 5 : undefined },
        { createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) },
      );
    }
    return ctx;
  };

  it("returns one page with the exact total, and pages never repeat or skip a story", async () => {
    const { alice, a } = seedMany(60); // + 1 fixture story = 61
    const seen = new Set<string>();
    let total = 0;
    for (let offset = 0; offset < 100; offset += 25) {
      const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=25&offset=${offset}&sort=name&order=asc`, { session: alice.session });
      expect(res.status).toBe(200);
      total = res.body.data.total;
      expect(res.body.data.documents.length).toBeLessThanOrEqual(25);
      for (const t of res.body.data.documents) {
        expect(seen.has(t.$id)).toBe(false);
        seen.add(t.$id);
      }
    }
    expect(total).toBe(61);
    expect(seen.size).toBe(61);
  });

  it("reads only the requested page from Appwrite (no full-collection scan)", async () => {
    const { alice, a } = seedMany(150);
    emulator.log = [];
    await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=10`, { session: alice.session });
    const taskReads = emulator.log.filter((l) => l.method === "GET" && l.path.endsWith("/collections/tasks/documents"));
    expect(taskReads).toHaveLength(1);
  });

  it("sorts on the server and keeps filters", async () => {
    const { alice, a } = seedMany(30);
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=5&sort=name&order=desc&weight=5`, { session: alice.session });
    const names = res.body.data.documents.map((t: { name: string }) => t.name);
    expect(names).toEqual([...names].sort().reverse());
    expect(res.body.data.documents.every((t: { weight: number }) => t.weight === 5)).toBe(true);
    expect(res.body.data.total).toBe(15);

    const none = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=100&weight=none`, { session: alice.session });
    expect(none.body.data.documents.every((t: { weight?: number }) => !t.weight)).toBe(true);
  });

  it("filters by a calendar day on the server", async () => {
    const { alice, a } = seedMany(14);
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=50&dueDate=${day(3)}`, { session: alice.session });
    expect(res.body.data.total).toBe(2);
  });

  it("returns an empty page past the end, and rejects oversized pages", async () => {
    const { alice, a } = seedMany(3);
    const past = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=25&offset=100`, { session: alice.session });
    expect(past.body.data).toMatchObject({ total: 4, documents: [] });
    const big = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=1000`, { session: alice.session });
    expect(big.status).toBe(400);
  });

  it("is still membership-checked", async () => {
    const { a } = seedMany(3);
    const stranger = seedUser("Stranger");
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=10`, { session: stranger.session });
    expect(res.status).toBe(403);
  });

  it("without a limit returns a bounded list and says when it was cut off", async () => {
    const { alice, a } = seedMany(5);
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(res.body.data).toMatchObject({ total: 6, truncated: false });
  });
});
