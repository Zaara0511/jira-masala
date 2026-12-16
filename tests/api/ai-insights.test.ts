import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSessionClientForTest } from "../support/session-client";
import { call, emulator, seedComment, seedTask, seedTwoWorkspaces, useEmulator } from "../support/api";

useEmulator();

beforeAll(() => {
  process.env.AI_PROVIDER = "mock";
  process.env.ALLOW_MOCK_AI = "1";
});
afterAll(() => {
  delete process.env.AI_PROVIDER;
  delete process.env.ALLOW_MOCK_AI;
});

function parseStream(text: string) {
  return text
    .split("\n")
    .filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
    .map((l) => JSON.parse(l.slice(6)));
}
const userMessage = (text: string) => ({ id: `m${Math.random()}`, role: "user", parts: [{ type: "text", text }] });
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function chat(session: string, workspaceId: string, text: string) {
  const res = await call("/api/ai/chat", { session, json: { workspaceId, messages: [userMessage(text)] } });
  expect(res.status).toBe(200);
  const chunks = parseStream(res.body as unknown as string);
  return {
    chunks,
    text: chunks.filter((c) => c.type === "text-delta").map((c) => c.delta).join(""),
    output: (tool: string) => {
      const call = chunks.find((c) => c.type === "tool-input-available" && c.toolName === tool);
      return call ? chunks.find((c) => c.type === "tool-output-available" && c.toolCallId === call.toolCallId)?.output : undefined;
    },
    input: (tool: string) => chunks.find((c) => c.type === "tool-input-available" && c.toolName === tool)?.input,
  };
}

describe("AI assistant: bottlenecks, handover and story updates", () => {
  it("answers 'what is blocking us' from real data through getBottlenecks", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    for (const name of ["Search API", "Search UI", "Search docs"]) {
      seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name, status: "IN_REVIEW" });
    }
    const r = await chat(alice.session, a.workspace.$id, "What is blocking us?");
    const report = r.output("getBottlenecks") as { bottlenecks: Array<{ kind: string }> };
    expect(report.bottlenecks[0].kind).toBe("REVIEW_QUEUE");
    expect(r.text).toContain("Work is waiting for review");
    expect(r.text).toContain("3 stories waiting in review");
  });

  it("prepares a handover brief for the current user", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const t = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Tax report", dueDate: `${day(-1)}T00:00:00.000Z` });
    seedComment(t, { $id: "someone", name: "Sam" }, "Which year does this cover?");
    const r = await chat(alice.session, a.workspace.$id, "Prepare a handover for me");
    expect(r.output("getHandoverBrief")).toMatchObject({ memberName: "Alice", counts: { open: 2, overdue: 1, unansweredQuestions: 1 } });
    expect(r.text).toBe("Open: 2, overdue: 1, open questions: 1.");
  });

  it("proposes a story update without changing anything", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const t = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Billing", status: "IN_PROGRESS" });
    const r = await chat(alice.session, a.workspace.$id, 'Move story "Billing" to review');
    expect(r.input("proposeTaskUpdate")).toMatchObject({ taskId: t.$id, status: "IN_REVIEW" });
    // proposeTaskUpdate has no server-side execute: the turn ends at the
    // review card, and nothing is written until the user applies it.
    expect(r.output("proposeTaskUpdate")).toBeUndefined();
    expect(emulator.all("tasks").find((x) => x.$id === t.$id)?.status).toBe("IN_PROGRESS");
  });
});

describe("AI insight tools refuse other workspaces", () => {
  it("getBottlenecks, getHandoverBrief and explainChangeImpact return errors, not data, across workspaces", async () => {
    const { alice, b, projectB, taskB } = seedTwoWorkspaces();
    const { getAITools } = await import("@/features/ai/server/tools");
    const databases = createSessionClientForTest(alice.session);
    const tools = getAITools(databases, { $id: alice.user.$id, name: "Alice" });
    const run = (tool: { execute?: (...args: never[]) => unknown }, input: unknown) =>
      (tool.execute as (i: unknown, o: unknown) => Promise<unknown>)(input, { toolCallId: "t", messages: [] });

    expect(await run(tools.getBottlenecks, { workspaceId: b.workspace.$id })).toMatchObject({ error: expect.stringMatching(/not a member/i) });
    expect(await run(tools.getHandoverBrief, { workspaceId: b.workspace.$id, memberId: b.member.$id })).toMatchObject({ error: expect.any(String) });
    expect(await run(tools.explainChangeImpact, { taskId: taskB.$id, weight: 5 })).toMatchObject({ error: expect.stringMatching(/not a member/i) });
    expect(projectB.workspaceId).toBe(b.workspace.$id);
  });

  it("rejects a project from another workspace even for a member of the first", async () => {
    const { alice, a, projectB } = seedTwoWorkspaces();
    const { getAITools } = await import("@/features/ai/server/tools");
    const tools = getAITools(createSessionClientForTest(alice.session), { $id: alice.user.$id, name: "Alice" });
    const out = await (tools.getBottlenecks.execute as (i: unknown, o: unknown) => Promise<unknown>)(
      { workspaceId: a.workspace.$id, projectId: projectB.$id },
      { toolCallId: "t", messages: [] },
    );
    expect(out).toEqual({ error: "Project not found in this workspace." });
  });
});
