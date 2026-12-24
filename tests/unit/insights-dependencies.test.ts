import { describe, expect, it } from "vitest";

import { TaskStatus } from "@/features/tasks/types";
import { detectBottlenecks } from "@/features/insights/lib/bottlenecks";
import { explainChangeImpact } from "@/features/insights/lib/change-impact";
import { buildHandoverBrief } from "@/features/insights/lib/handover";
import type { InsightTask } from "@/features/insights/lib/flow";

const NOW = new Date("2026-12-16T09:00:00Z");
const day = (offset: number) => `${new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`;
const names = new Map([["m1", "Asha"], ["m2", "Ben"]]);

const story = (id: string, over: Partial<InsightTask> = {}): InsightTask => ({
  id,
  name: id,
  status: TaskStatus.TODO,
  assigneeId: "m1",
  projectId: "p1",
  dueDate: day(20),
  weight: 3,
  createdAt: day(-10),
  updatedAt: day(-1),
  ...over,
});
const link = (blockerId: string, blockedId: string) => ({ blockerId, blockedId });

describe("Bottleneck Finder with dependencies", () => {
  it("reports blocked stories with their actual blockers, and nothing when the blocker is done", () => {
    const tasks = [story("Auth API", { status: TaskStatus.IN_PROGRESS }), story("Login")];
    const report = detectBottlenecks({ tasks, statusChanges: [], memberNames: names, dependencies: [link("Auth API", "Login")], now: NOW });
    const blocked = report.bottlenecks.find((b) => b.kind === "BLOCKED_STORIES")!;
    expect(blocked.tasks.map((t) => t.name)).toEqual(["Login"]);
    expect(blocked.evidence.join(" ")).toContain('"Login" waits on "Auth API"');

    const done = detectBottlenecks({
      tasks: [story("Auth API", { status: TaskStatus.DONE }), story("Login")],
      statusChanges: [],
      memberNames: names,
      dependencies: [link("Auth API", "Login")],
      now: NOW,
    });
    expect(done.bottlenecks.some((b) => b.kind === "BLOCKED_STORIES")).toBe(false);
    // ...but a finished blocker with idle downstream work is reported.
    expect(done.bottlenecks.find((b) => b.kind === "READY_NOT_STARTED")?.tasks.map((t) => t.name)).toEqual(["Login"]);
  });

  it("finds key blockers and overdue blockers without double-reporting", () => {
    const tasks = [
      story("Payments core", { status: TaskStatus.IN_PROGRESS }),
      story("Checkout"),
      story("Refunds"),
      story("Schema", { status: TaskStatus.IN_PROGRESS, dueDate: day(-2) }),
      story("Reports"),
    ];
    const deps = [link("Payments core", "Checkout"), link("Payments core", "Refunds"), link("Schema", "Reports"), link("Schema", "Refunds")];
    const report = detectBottlenecks({ tasks, statusChanges: [], memberNames: names, dependencies: deps, now: NOW });
    const key = report.bottlenecks.filter((b) => b.kind === "KEY_BLOCKER");
    expect(key.map((b) => b.title)).toEqual(['"Payments core" is blocking 2 stories']);
    const overdue = report.bottlenecks.filter((b) => b.kind === "OVERDUE_BLOCKER");
    expect(overdue).toHaveLength(1);
    expect(overdue[0].severity).toBe("HIGH");
    // The overdue blocker first, then every unfinished story waiting on it.
    expect(overdue[0].tasks.map((t) => t.name)).toEqual(["Schema", "Reports", "Refunds"]);
  });

  it("reports the longest unfinished chain in order", () => {
    const tasks = ["Auth API", "User Login", "Dashboard", "Analytics"].map((n) => story(n));
    const deps = [link("Auth API", "User Login"), link("User Login", "Dashboard"), link("Dashboard", "Analytics")];
    const chain = detectBottlenecks({ tasks, statusChanges: [], memberNames: names, dependencies: deps, now: NOW }).bottlenecks.find((b) => b.kind === "LONG_CHAIN")!;
    expect(chain.evidence[0]).toBe('"Auth API" → "User Login" → "Dashboard" → "Analytics".');
  });

  it("names a blocker from another project without counting it in scope", () => {
    const report = detectBottlenecks({
      tasks: [story("Mobile login", { projectId: "mobile" })],
      contextTasks: [story("Auth API", { projectId: "api", status: TaskStatus.IN_PROGRESS })],
      statusChanges: [],
      memberNames: names,
      dependencies: [link("Auth API", "Mobile login")],
      now: NOW,
    });
    expect(report.snapshot.open).toBe(1);
    expect(report.bottlenecks.find((b) => b.kind === "BLOCKED_STORIES")!.evidence.join(" ")).toContain('"Auth API"');
  });

  it("says when no dependencies are recorded", () => {
    const report = detectBottlenecks({ tasks: [story("A")], statusChanges: [], memberNames: names, now: NOW });
    expect(report.limitations[0]).toMatch(/No dependencies are recorded/);
  });
});

describe("Change Impact with dependencies", () => {
  const tasks = [
    story("Auth API", { dueDate: day(5) }),
    story("User Login", { dueDate: day(7) }),
    story("Dashboard", { dueDate: day(9) }),
    story("Analytics", { dueDate: day(12) }),
  ];
  const deps = [link("Auth API", "User Login"), link("User Login", "Dashboard"), link("Dashboard", "Analytics")];

  it("delaying a blocker separates direct dependents from downstream ones and flags date conflicts", () => {
    const impact = explainChangeImpact({ task: tasks[0], change: { dueDate: day(8) }, workspaceTasks: tasks, memberNames: names, dependencies: deps, now: NOW });
    expect(impact.dependencies.direct.map((d) => [d.name, d.distance, d.dueBeforeBlocker])).toEqual([["User Login", 1, true]]);
    expect(impact.dependencies.downstream.map((d) => [d.name, d.distance])).toEqual([["Dashboard", 2], ["Analytics", 3]]);
    const conflict = impact.notes.find((n) => n.message.includes('"User Login"'))!;
    expect(conflict).toMatchObject({ level: "warning", certainty: "calculated" });
    expect(impact.notes.find((n) => /further down the chain/.test(n.message))?.certainty).toBe("estimate");
    expect(impact.level).toBe("warning");
  });

  it("finishing a blocker lists exactly the stories it unblocks", () => {
    const impact = explainChangeImpact({ task: tasks[0], change: { status: TaskStatus.DONE }, workspaceTasks: tasks, memberNames: names, dependencies: deps, now: NOW });
    expect(impact.dependencies.unblocks.map((d) => d.name)).toEqual(["User Login"]);
  });

  it("does not claim unblocking while another blocker is still open", () => {
    const extra = [...tasks, story("Design")];
    const impact = explainChangeImpact({ task: tasks[0], change: { status: TaskStatus.DONE }, workspaceTasks: extra, memberNames: names, dependencies: [...deps, link("Design", "User Login")], now: NOW });
    expect(impact.dependencies.unblocks).toEqual([]);
  });

  it("reassigning a blocker says how many stories wait on it", () => {
    const impact = explainChangeImpact({ task: tasks[0], change: { assigneeId: "m2" }, workspaceTasks: tasks, memberNames: names, dependencies: deps, now: NOW });
    expect(impact.notes.some((n) => /1 story waits on this one/.test(n.message))).toBe(true);
  });

  it("warns when a story's new date is before a blocker it waits on", () => {
    const impact = explainChangeImpact({ task: tasks[1], change: { dueDate: day(3) }, workspaceTasks: tasks, memberNames: names, dependencies: deps, now: NOW });
    expect(impact.notes.some((n) => /before "Auth API"/.test(n.message))).toBe(true);
  });
});

describe("Handover Brief with dependencies", () => {
  it("lists what the member is blocked by and what others wait on", () => {
    const tasks = [
      story("Auth API", { assigneeId: "m2", status: TaskStatus.IN_PROGRESS }),
      story("Login", { assigneeId: "m1" }),
      story("Billing", { assigneeId: "m1", status: TaskStatus.IN_PROGRESS }),
      story("Invoices", { assigneeId: "m2" }),
    ];
    const brief = buildHandoverBrief({
      memberId: "m1",
      tasks,
      comments: [],
      statusChanges: [],
      memberNames: names,
      dependencies: [link("Auth API", "Login"), link("Billing", "Invoices")],
      now: NOW,
    });
    expect(brief.blockedBy).toEqual([expect.objectContaining({ storyName: "Login", otherName: "Auth API", otherOwner: "Ben" })]);
    expect(brief.waitingOnThem).toEqual([expect.objectContaining({ storyName: "Billing", otherName: "Invoices", otherOwner: "Ben" })]);
    expect(brief.counts).toMatchObject({ blocked: 1, blocking: 1 });
    expect(brief.openWork.find((t) => t.name === "Login")!.flags).toContain("blocked");
  });
});
