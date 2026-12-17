import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mockAiCalls } from "@/features/ai/server/mock-provider";
import { computeWorkloadScore } from "@/features/ai/server/tools";
import { TaskStatus } from "@/features/tasks/types";

import { call, emulator, seedTask, seedTwoWorkspaces, useEmulator } from "../support/api";

useEmulator();

beforeAll(() => {
  process.env.AI_PROVIDER = "mock";
  process.env.ALLOW_MOCK_AI = "1";
});
afterAll(() => {
  delete process.env.AI_PROVIDER;
  delete process.env.ALLOW_MOCK_AI;
});

/** Parse a UI message SSE stream into its JSON chunks. */
function parseStream(text: string) {
  return text
    .split("\n")
    .filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
    .map((l) => JSON.parse(l.slice(6)));
}

const userMessage = (text: string) => ({ id: `m${Math.random()}`, role: "user", parts: [{ type: "text", text }] });

describe("BUG-05: creating the same story twice never duplicates it", () => {
  it("returns the original story when the same requestId is replayed", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const body = {
      name: "AI story", status: "TODO", dueDate: "2026-12-25",
      workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id,
      requestId: "aiabc123def456-0",
    };
    const first = await call("/api/tasks", { session: alice.session, json: body });
    const second = await call("/api/tasks", { session: alice.session, json: body });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.$id).toBe(first.body.data.$id);
    expect(emulator.all("tasks").filter((t) => t.name === "AI story")).toHaveLength(1);
  });

  it("creates exactly one story when two identical clicks race", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const body = {
      name: "Race", status: "TODO", dueDate: "2026-12-25",
      workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id,
      requestId: "airace000000000-0",
    };
    const results = await Promise.all([1, 2, 3].map(() => call("/api/tasks", { session: alice.session, json: body })));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.body.data.$id)).size).toBe(1);
    expect(emulator.all("tasks").filter((t) => t.name === "Race")).toHaveLength(1);
  });

  it("does not let a requestId from another workspace's story be reused", async () => {
    const { alice, bob, a, b, projectA, projectB } = seedTwoWorkspaces();
    await call("/api/tasks", {
      session: bob.session,
      json: { name: "B", status: "TODO", dueDate: "2026-12-25", workspaceId: b.workspace.$id, projectId: projectB.$id, assigneeId: b.member.$id, requestId: "shared-key-0" },
    });
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { name: "A", status: "TODO", dueDate: "2026-12-25", workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, requestId: "shared-key-0" },
    });
    expect(res.status).toBe(409);
  });
});

describe("BUG-06: the AI proposal preserves due date, status, assignee, project and weight", () => {
  it("proposes exactly the requested fields, resolving 'me' to the caller's member", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/ai/chat", {
      session: alice.session,
      headers: { "x-timezone": "Asia/Calcutta" },
      json: {
        workspaceId: a.workspace.$id,
        messages: [userMessage('Create a story named "QA-AI-Story" in project "Project A" due 2026-12-25 status Todo weight 2 assigned to me')],
      },
    });
    expect(res.status).toBe(200);
    const chunks = parseStream(res.body as unknown as string);
    const proposal = chunks.find((c) => c.type === "tool-input-available" && c.toolName === "proposeStory");
    expect(proposal?.input).toMatchObject({
      title: "QA-AI-Story",
      projectId: projectA.$id,
      dueDate: "2026-12-25",
      status: "TODO",
      assigneeId: a.member.$id,
      // The user's "weight 2" is the estimate; priority is a separate field.
      estimate: 2,
    });
  });

  it("saves the requested calendar day, not the moment of creation", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    // What the fixed proposal card sends.
    const res = await call("/api/tasks", {
      session: alice.session,
      json: { name: "QA-AI-Story", status: "TODO", dueDate: "2026-12-25", weight: 2, workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, requestId: "aidate000000000-0" },
    });
    expect(res.status).toBe(200);
    const saved = emulator.collection("tasks").get(res.body.data.$id)!;
    expect(saved.dueDate).toBe("2026-12-25T00:00:00.000+00:00");
    expect(saved.status).toBe("TODO");
    expect(saved.weight).toBe(2);
    expect(saved.assigneeId).toBe(a.member.$id);
  });
});

describe("BUG-15: the AI reports due dates on the right day for every timezone", () => {
  it("returns a legacy IST-stored due date as the intended calendar day", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    // Dec 17 picked in IST was stored as Dec 16 18:30Z by the old picker.
    seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "QA-Task UI created", dueDate: "2026-12-16T18:30:00.000Z" });

    const res = await call("/api/ai/chat", {
      session: alice.session,
      headers: { "x-timezone": "Asia/Calcutta" },
      json: { workspaceId: a.workspace.$id, messages: [userMessage("What is assigned to me?")] },
    });
    const chunks = parseStream(res.body as unknown as string);
    const output = chunks.find((c) => c.type === "tool-output-available");
    const task = (output?.output as Array<{ name: string; dueDate: string }>).find((t) => t.name === "QA-Task UI created");
    expect(task?.dueDate).toBe("2026-12-17");
    const text = chunks.filter((c) => c.type === "text-delta").map((c) => c.delta).join("");
    expect(text).toContain("QA-Task UI created — Due Date: 2026-12-17");
  });

  it("tells the model today's date in the user's timezone", async () => {
    const { alice, a } = seedTwoWorkspaces();
    await call("/api/ai/chat", {
      session: alice.session,
      headers: { "x-timezone": "Asia/Calcutta" },
      json: { workspaceId: a.workspace.$id, messages: [userMessage("hello")] },
    });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Calcutta" }).format(new Date());
    expect(mockAiCalls.at(-1)?.system).toContain(`Today's date: ${today} (timezone Asia/Calcutta)`);
  });

  it("counts a story due today as upcoming, not overdue, in the user's timezone", () => {
    // 23:00 on Dec 15 in IST is still Dec 15 there, but already Dec 15 17:30Z.
    const now = new Date("2026-12-15T17:30:00Z");
    const score = computeWorkloadScore([{ status: TaskStatus.TODO, dueDate: "2026-12-15", weight: 1 }], now, "Asia/Calcutta");
    expect(score.overdueTasks).toBe(0);
    expect(score.upcomingDeadlineTasks).toBe(1);
  });
});

describe("POT-08 / BUG-14: validation happens before any model call", () => {
  it("returns 403 for a workspace the user is not a member of, without calling the model", async () => {
    const { alice, b } = seedTwoWorkspaces();
    const before = mockAiCalls.length;
    const res = await call("/api/ai/chat", { session: alice.session, json: { workspaceId: b.workspace.$id, messages: [userMessage("hi")] } });
    expect(res.status).toBe(403);
    expect(mockAiCalls.length).toBe(before);
  });

  it("returns 400 for an empty prompt or a missing workspace", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const empty = await call("/api/ai/chat", { session: alice.session, json: { workspaceId: a.workspace.$id, messages: [userMessage("   ")] } });
    expect(empty.status).toBe(400);
    const noWs = await call("/api/ai/chat", { session: alice.session, json: { messages: [userMessage("hi")] } });
    expect(noWs.status).toBe(400);
  });

  it("returns 401 when signed out", async () => {
    const res = await call("/api/ai/chat", { json: { workspaceId: "x", messages: [userMessage("hi")] } });
    expect(res.status).toBe(401);
  });

  it("ends a stalled model call with a timeout error instead of hanging forever", async () => {
    process.env.MOCK_AI_SLOW_MS = "60000";
    process.env.AI_FIRST_CHUNK_TIMEOUT_MS = "1000";
    const { alice, a } = seedTwoWorkspaces();
    const started = Date.now();
    const res = await call("/api/ai/chat", { session: alice.session, json: { workspaceId: a.workspace.$id, messages: [userMessage("slow please")] } });
    const chunks = parseStream(res.body as unknown as string);
    expect(chunks.some((c) => c.type === "error" && String(c.errorText).includes("AI_TIMEOUT"))).toBe(true);
    expect(Date.now() - started).toBeLessThan(10_000);
    delete process.env.MOCK_AI_SLOW_MS;
    delete process.env.AI_FIRST_CHUNK_TIMEOUT_MS;
  });
});
