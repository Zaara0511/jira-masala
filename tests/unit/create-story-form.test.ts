import { describe, expect, it } from "vitest";

import { makeQueryClient } from "@/components/query-provider";
import { NETWORK_ERROR_MESSAGE, networkSafeFetch } from "@/lib/network";
import { cleanResult, type AutofillContext } from "@/features/ai/server/autofill";
import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { formHasContent, missingRequired, pendingMessage, stillNeeded, submitHint } from "@/features/tasks/lib/create-form";

describe("saves and loads are never paused by the browser's online flag", () => {
  it("tries queries and mutations even when the browser says it is offline", () => {
    const client = makeQueryClient();
    expect(client.getDefaultOptions().queries?.networkMode).toBe("always");
    expect(client.getDefaultOptions().mutations?.networkMode).toBe("always");
  });

  it("turns a failed request into a clear message, but keeps a cancel a cancel", async () => {
    const failing = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    await expect(networkSafeFetch(failing)("http://x/api")).rejects.toThrow(NETWORK_ERROR_MESSAGE);

    const aborted = (async () => {
      throw new DOMException("The user aborted a request.", "AbortError");
    }) as typeof fetch;
    await expect(networkSafeFetch(aborted)("http://x/api")).rejects.toMatchObject({ name: "AbortError" });

    const ok = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    expect((await networkSafeFetch(ok)("http://x/api")).status).toBe(500);
  });
});

describe("required fields", () => {
  const full = { name: "Fix login", status: TaskStatus.TODO, projectId: "p", dueDate: new Date(), assigneeId: "m" };

  it("lists what is missing in the form's order", () => {
    expect(missingRequired(full)).toEqual([]);
    expect(missingRequired({ ...full, dueDate: undefined })).toEqual(["dueDate"]);
    expect(missingRequired({ name: "  ", status: undefined, projectId: "", dueDate: undefined, assigneeId: undefined })).toEqual([
      "name",
      "dueDate",
      "status",
      "projectId",
      "assigneeId",
    ]);
  });

  it("says what to add beside Create story", () => {
    expect(submitHint([])).toBeNull();
    expect(submitHint(["dueDate"])).toBe("Add a due date to create this story.");
    expect(submitHint(["projectId", "dueDate"])).toBe("Add a project and a due date to create this story.");
    expect(submitHint(["name", "dueDate", "assigneeId"])).toBe("Add a story name, a due date and an assignee to create this story.");
  });

  it("says what is still needed after Auto-fill", () => {
    expect(stillNeeded([])).toBeNull();
    expect(stillNeeded(["projectId", "dueDate"])).toBe("Still needed: project, due date");
  });
});

describe("pending suggestions", () => {
  it("names what will be applied once a project is chosen", () => {
    expect(pendingMessage({ priority: TaskPriority.URGENT, assignee: "you" })).toBe("Choose a project to apply: Urgent, assigned to you");
    expect(pendingMessage({ priority: null, assignee: "Kabir Shah" })).toBe("Choose a project to apply: assigned to Kabir Shah");
    expect(pendingMessage({ priority: TaskPriority.HIGH, assignee: null })).toBe("Choose a project to apply: High");
    expect(pendingMessage({ priority: null, assignee: null })).toBeNull();
  });
});

describe("does the form hold anything worth keeping?", () => {
  const defaults = { projectId: "p1", status: TaskStatus.TODO };
  const empty = { name: "", description: "", projectId: "p1", status: TaskStatus.TODO };

  it("is empty when only the preset project and status are there", () => {
    expect(formHasContent(empty, defaults, { idea: "  ", blockers: 0 })).toBe(false);
  });

  it.each([
    ["an idea", empty, { idea: "Fix login", blockers: 0 }],
    ["a name", { ...empty, name: "Fix" }, { idea: "", blockers: 0 }],
    ["a description", { ...empty, description: "Notes" }, { idea: "", blockers: 0 }],
    ["a due date", { ...empty, dueDate: new Date() }, { idea: "", blockers: 0 }],
    ["an assignee", { ...empty, assigneeId: "m" }, { idea: "", blockers: 0 }],
    ["a priority", { ...empty, priority: TaskPriority.HIGH }, { idea: "", blockers: 0 }],
    ["points", { ...empty, weight: 3 }, { idea: "", blockers: 0 }],
    ["another project", { ...empty, projectId: "p2" }, { idea: "", blockers: 0 }],
    ["another status", { ...empty, status: TaskStatus.DONE }, { idea: "", blockers: 0 }],
    ["a blocker", empty, { idea: "", blockers: 1 }],
  ])("has content with %s", (_name, values, extra) => {
    expect(formHasContent(values, defaults, extra)).toBe(true);
  });
});

describe("server: priority and assignee without a project, and gibberish", () => {
  const ctx = (over: Partial<AutofillContext> = {}): AutofillContext => ({
    today: "2026-12-24",
    projects: new Map([
      ["p1", { id: "p1", name: "Web", canPlan: true }],
      ["p2", { id: "p2", name: "Ops", canPlan: false }],
    ]),
    memberIds: new Set(["me", "kabir", "nobody-assignable"]),
    meMemberId: "me",
    assignable: { p1: ["me", "kabir"], p2: ["me"] },
    currentProjectId: null,
    filledStatus: null,
    idea: "Urgent: checkout crashes on iPhone, assign to me",
    ...over,
  });
  const raw = { title: "Fix checkout crash on iPhone", priority: TaskPriority.URGENT as const, assigneeId: "me", projectId: null };

  it("keeps them as pending (not applied) when no project is chosen", () => {
    const { result } = cleanResult(raw, ctx());
    expect(result).toMatchObject({ priority: null, assigneeId: null, pending: { priority: TaskPriority.URGENT, assigneeId: "me", assigneeIsMe: true } });
    expect(result.canPlan).toEqual(["p1"]);
  });

  it("never keeps a person who can't be assigned anywhere, or a priority nobody may set", () => {
    expect(cleanResult({ ...raw, assigneeId: "nobody-assignable" }, ctx()).result.pending.assigneeId).toBeNull();
    expect(cleanResult({ ...raw, assigneeId: "stranger" }, ctx()).result.pending.assigneeId).toBeNull();
    const noPlanning = ctx({ projects: new Map([["p2", { id: "p2", name: "Ops", canPlan: false }]]), assignable: { p2: ["me"] } });
    expect(cleanResult(raw, noPlanning).result.pending.priority).toBeNull();
  });

  it("has nothing pending once there is a project", () => {
    const { result } = cleanResult(raw, ctx({ currentProjectId: "p1" }));
    expect(result).toMatchObject({ priority: TaskPriority.URGENT, assigneeId: "me", pending: { priority: null, assigneeId: null } });
  });

  it("shows only the question for gibberish: no invented title or other fields", () => {
    const { result } = cleanResult(
      { title: "Clarify task", description: "Clarify what is needed.", acceptanceCriteria: ["Task is clear"], estimate: 1, question: "What would you like to do?", projectId: "p1" },
      ctx({ idea: "asdfgh" }),
    );
    expect(result).toMatchObject({ title: null, description: null, acceptanceCriteria: [], estimate: null, projectId: null, status: null, question: "What would you like to do?" });
  });

  it("fills nothing, not even the default status, when the answer is only a question (seen live)", () => {
    const { result } = cleanResult({ title: null, description: null, acceptanceCriteria: [], question: "What would you like to accomplish?", projectId: "p1" }, ctx({ idea: "asdfgh", currentProjectId: "p1" }));
    expect(result).toMatchObject({ title: null, status: null, projectId: null, question: "What would you like to accomplish?" });
  });

  it("keeps a title that comes from the idea, even with a question", () => {
    const { result } = cleanResult({ title: "Improve homepage appearance", question: "What should change?" }, ctx({ idea: "Make the homepage nicer" }));
    expect(result.title).toBe("Improve homepage appearance");
    const login = cleanResult({ title: "Fix login bug", description: "Login fails.", question: "Which error?" }, ctx({ idea: "fix login bug" }));
    expect(login.result).toMatchObject({ title: "Fix login bug", description: "Login fails." });
  });
});

describe("server: a longer idea the model rewords keeps its title", () => {
  it("only judges short ideas", () => {
    const ctx: AutofillContext = {
      today: "2026-12-24", projects: new Map([["p1", { id: "p1", name: "Web", canPlan: true }]]), memberIds: new Set(), assignable: { p1: [] },
      currentProjectId: "p1", filledStatus: null, idea: "Make payments at checkout feel faster for shoppers",
    };
    expect(cleanResult({ title: "Speed up the purchase flow", question: "Which step is slow?" }, ctx).result.title).toBe("Speed up the purchase flow");
  });
});
