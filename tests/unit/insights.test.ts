import { describe, expect, it } from "vitest";

import { TaskStatus } from "@/features/tasks/types";
import { detectBottlenecks, BOTTLENECK_RULES } from "@/features/insights/lib/bottlenecks";
import { explainChangeImpact } from "@/features/insights/lib/change-impact";
import { buildHandoverBrief, looksLikeQuestion } from "@/features/insights/lib/handover";
import { statusAge, indexStatusChanges, statusChangeFromActivity, type InsightTask, type StatusChange } from "@/features/insights/lib/flow";
import { computeWorkloadScore } from "@/lib/workload";

const NOW = new Date("2026-12-16T09:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const dayKey = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10);

let seq = 0;
const task = (over: Partial<InsightTask> = {}): InsightTask => ({
  id: `t${++seq}`,
  name: `Story ${seq}`,
  status: TaskStatus.TODO,
  assigneeId: "m1",
  projectId: "p1",
  dueDate: `${dayKey(30)}T00:00:00.000Z`,
  weight: 3,
  createdAt: daysAgo(20),
  updatedAt: daysAgo(1),
  ...over,
});
const names = new Map([
  ["m1", "Asha"],
  ["m2", "Ben"],
  ["m3", "Chen"],
]);
const moved = (t: InsightTask, to: TaskStatus, ago: number, from?: TaskStatus): StatusChange => ({ taskId: t.id, from, to, at: daysAgo(ago) });

describe("status history", () => {
  it("uses the recorded entry into the current status", () => {
    const t = task({ status: TaskStatus.IN_REVIEW });
    const changes = indexStatusChanges([moved(t, TaskStatus.IN_PROGRESS, 9), moved(t, TaskStatus.IN_REVIEW, 4)]);
    expect(statusAge(t, changes, NOW)).toMatchObject({ days: 4, source: "history" });
  });

  it("falls back to creation time when the story never changed status", () => {
    const t = task({ createdAt: daysAgo(12) });
    expect(statusAge(t, new Map(), NOW)).toMatchObject({ days: 12, source: "created" });
  });

  it("marks the age approximate when history does not cover the current status", () => {
    const t = task({ status: TaskStatus.IN_REVIEW, updatedAt: daysAgo(2) });
    const changes = indexStatusChanges([moved(t, TaskStatus.IN_PROGRESS, 9)]);
    expect(statusAge(t, changes, NOW)).toMatchObject({ days: 2, source: "updated" });
  });

  it("parses activity metadata and ignores no-op or malformed entries", () => {
    expect(statusChangeFromActivity({ entityId: "t", metadata: '{"previousStatus":"TODO","newStatus":"DONE"}', $createdAt: "x" })).toMatchObject({ from: "TODO", to: "DONE" });
    expect(statusChangeFromActivity({ entityId: "t", metadata: '{"previousStatus":"TODO","newStatus":"TODO"}', $createdAt: "x" })).toBeNull();
    expect(statusChangeFromActivity({ entityId: "t", metadata: "not json", $createdAt: "x" })).toBeNull();
    expect(statusChangeFromActivity({ entityId: null, metadata: '{"newStatus":"DONE"}', $createdAt: "x" })).toBeNull();
  });
});

describe("Bottleneck Detective", () => {
  it("finds a review queue with evidence and the waiting stories, oldest first", () => {
    const r1 = task({ status: TaskStatus.IN_REVIEW, name: "Checkout API" });
    const r2 = task({ status: TaskStatus.IN_REVIEW, name: "Login page", dueDate: `${dayKey(1)}T00:00:00.000Z` });
    const r3 = task({ status: TaskStatus.IN_REVIEW, name: "Emails" });
    const ip = task({ status: TaskStatus.IN_PROGRESS });
    const report = detectBottlenecks({
      tasks: [r1, r2, r3, ip],
      statusChanges: [moved(r1, TaskStatus.IN_REVIEW, 5), moved(r2, TaskStatus.IN_REVIEW, 2), moved(r3, TaskStatus.IN_REVIEW, 1), moved(ip, TaskStatus.IN_PROGRESS, 1)],
      memberNames: names,
      now: NOW,
    });
    const queue = report.bottlenecks.find((b) => b.kind === "REVIEW_QUEUE")!;
    expect(queue).toBeDefined();
    expect(queue.severity).toBe("HIGH"); // one of them is due tomorrow
    expect(queue.tasks.map((t) => t.name)).toEqual(["Checkout API", "Login page", "Emails"]);
    expect(queue.evidence.join(" ")).toContain("3 stories waiting in review, against 1 story in progress");
    expect(queue.evidence.join(" ")).toContain("5 days");
    expect(queue.confidence).toBe("measured");
    expect(report.snapshot.oldestReviewWaitDays).toBe(5);
    expect(report.headline).toContain("Work is waiting for review");
  });

  it("does not report a single story in review as a queue", () => {
    const report = detectBottlenecks({
      tasks: [task({ status: TaskStatus.IN_REVIEW, createdAt: daysAgo(30) })],
      statusChanges: [],
      memberNames: names,
      now: NOW,
    });
    expect(report.bottlenecks.some((b) => b.kind === "REVIEW_QUEUE")).toBe(false);
  });

  it("flags stories stuck in progress past the threshold, and only those", () => {
    const old = task({ status: TaskStatus.IN_PROGRESS, name: "Old" });
    const fresh = task({ status: TaskStatus.IN_PROGRESS, name: "Fresh" });
    const report = detectBottlenecks({
      tasks: [old, fresh],
      statusChanges: [moved(old, TaskStatus.IN_PROGRESS, BOTTLENECK_RULES.stalledDays + 2), moved(fresh, TaskStatus.IN_PROGRESS, 1)],
      memberNames: names,
      now: NOW,
    });
    const stalled = report.bottlenecks.find((b) => b.kind === "STALLED_IN_PROGRESS")!;
    expect(stalled.tasks.map((t) => t.name)).toEqual(["Old"]);
    expect(stalled.tasks[0].daysInStatus).toBe(BOTTLENECK_RULES.stalledDays + 2);
  });

  it("reports overdue work concentrated on one member with their workload score", () => {
    const overdue = (n: number) => task({ assigneeId: "m2", dueDate: `${dayKey(-n)}T00:00:00.000Z`, status: TaskStatus.IN_PROGRESS });
    const tasks = [overdue(3), overdue(5), task({ assigneeId: "m1" })];
    const report = detectBottlenecks({ tasks, statusChanges: [], memberNames: names, now: NOW });
    const finding = report.bottlenecks.find((b) => b.kind === "OVERDUE_CONCENTRATION")!;
    expect(finding.memberNames).toEqual(["Ben"]);
    const expected = computeWorkloadScore(tasks.filter((t) => t.assigneeId === "m2").map((t) => ({ status: t.status, dueDate: t.dueDate!, weight: t.weight! })), NOW);
    expect(finding.evidence.join(" ")).toContain(`Workload score ${expected.workloadScore}`);
  });

  it("detects work concentration only when others exist and the share is high", () => {
    const heavy = Array.from({ length: 4 }, () => task({ assigneeId: "m1", weight: 5 }));
    const report = detectBottlenecks({ tasks: [...heavy, task({ assigneeId: "m2", weight: 2 })], statusChanges: [], memberNames: names, now: NOW });
    const finding = report.bottlenecks.find((b) => b.kind === "WORK_CONCENTRATION")!;
    expect(finding.title).toBe("91% of open work sits with Asha");
    expect(finding.severity).toBe("HIGH");

    const solo = detectBottlenecks({ tasks: heavy, statusChanges: [], memberNames: new Map([["m1", "Asha"]]), now: NOW });
    expect(solo.bottlenecks.some((b) => b.kind === "WORK_CONCENTRATION")).toBe(false);
  });

  it("flags not-started work that is due, and work assigned to someone who left", () => {
    const report = detectBottlenecks({
      tasks: [task({ status: TaskStatus.BACKLOG, dueDate: `${dayKey(-1)}T00:00:00.000Z` }), task({ assigneeId: "gone" })],
      statusChanges: [],
      memberNames: names,
      now: NOW,
    });
    expect(report.bottlenecks.find((b) => b.kind === "NOT_STARTED_BUT_DUE")?.severity).toBe("HIGH");
    const orphaned = report.bottlenecks.find((b) => b.kind === "ORPHANED_ASSIGNEE")!;
    expect(orphaned.tasks[0].assigneeName).toBe("Former member");
  });

  it("says plainly when nothing is stuck, ignores done work, and states its limits", () => {
    const report = detectBottlenecks({ tasks: [task(), task({ status: TaskStatus.DONE, dueDate: `${dayKey(-9)}T00:00:00.000Z` })], statusChanges: [], memberNames: names, now: NOW });
    expect(report.bottlenecks).toEqual([]);
    expect(report.headline).toMatch(/No bottleneck found/);
    // With no recorded links, the report says dependencies were not analysed.
    expect(report.limitations.join(" ")).toMatch(/No dependencies are recorded/);
    expect(detectBottlenecks({ tasks: [], statusChanges: [], memberNames: names, now: NOW }).headline).toMatch(/no open work/);
  });

  it("sorts findings by severity", () => {
    const report = detectBottlenecks({
      tasks: [task({ status: TaskStatus.TODO, dueDate: `${dayKey(2)}T00:00:00.000Z` }), task({ assigneeId: "gone", status: TaskStatus.TODO, dueDate: `${dayKey(-2)}T00:00:00.000Z` })],
      statusChanges: [],
      memberNames: names,
      now: NOW,
    });
    const ranks = report.bottlenecks.map((b) => ({ HIGH: 0, MEDIUM: 1, LOW: 2 })[b.severity]);
    expect([...ranks].sort()).toEqual(ranks);
  });
});

describe("Change Impact Explainer", () => {
  const busy = Array.from({ length: 6 }, () => task({ assigneeId: "m2", weight: 5, status: TaskStatus.IN_PROGRESS }));

  it("shows both people's workload before and after a reassignment, using the canonical formula", () => {
    const t = task({ assigneeId: "m1", weight: 8 });
    const impact = explainChangeImpact({ task: t, change: { assigneeId: "m2" }, workspaceTasks: [t, ...busy], memberNames: names, now: NOW });
    const from = impact.workload.find((w) => w.memberId === "m1")!;
    const to = impact.workload.find((w) => w.memberId === "m2")!;
    expect(from.role).toBe("current assignee");
    expect(to.role).toBe("new assignee");
    expect(from.after.activeTasks).toBe(from.before.activeTasks - 1);
    expect(to.after.activeTasks).toBe(to.before.activeTasks + 1);
    const expectedAfter = computeWorkloadScore([...busy, { ...t, assigneeId: "m2" }].map((x) => ({ status: x.status, dueDate: x.dueDate!, weight: x.weight! })), NOW);
    expect(to.after.workloadScore).toBe(expectedAfter.workloadScore);
    expect(to.after.workloadLevel).toBe("High");
    expect(impact.level).toBe("warning");
    expect(impact.notes.find((n) => n.message.startsWith("Ben's workload rises"))?.certainty).toBe("calculated");
    expect(impact.changedFields).toEqual(["assigneeId"]);
  });

  it("warns when a new due date is already in the past", () => {
    const t = task();
    const impact = explainChangeImpact({ task: t, change: { dueDate: `${dayKey(-2)}T00:00:00.000Z` }, workspaceTasks: [t], memberNames: names, now: NOW });
    expect(impact.deadline?.after.state).toBe("overdue");
    expect(impact.notes.some((n) => n.level === "warning" && /overdue immediately/.test(n.message))).toBe(true);
  });

  it("labels a pulled-in deadline for not-started work as an estimate", () => {
    const t = task({ status: TaskStatus.TODO });
    const impact = explainChangeImpact({ task: t, change: { dueDate: `${dayKey(2)}T00:00:00.000Z` }, workspaceTasks: [t], memberNames: names, now: NOW });
    const note = impact.notes.find((n) => /deadline window/.test(n.message))!;
    expect(note.certainty).toBe("estimate");
    expect(note.message).toMatch(/has not started/);
  });

  it("reports no change when the proposed values equal the current ones", () => {
    const t = task();
    const impact = explainChangeImpact({ task: t, change: { assigneeId: "m1", dueDate: t.dueDate }, workspaceTasks: [t], memberNames: names, now: NOW });
    expect(impact.changedFields).toEqual([]);
    expect(impact.workload).toEqual([]);
    expect(impact.level).toBe("none");
  });

  it("explains that completing a story removes it from workload", () => {
    const t = task({ status: TaskStatus.IN_PROGRESS });
    const impact = explainChangeImpact({ task: t, change: { status: TaskStatus.DONE }, workspaceTasks: [t], memberNames: names, now: NOW });
    expect(impact.workload[0].after.activeTasks).toBe(0);
    expect(impact.notes.some((n) => /removes it from workload/.test(n.message))).toBe(true);
    expect(impact.limitations.join(" ")).toMatch(/No dependencies are recorded/);
  });
});

describe("Handover brief", () => {
  it("lists open work most-urgent first with flags, and excludes other people's stories", () => {
    const late = task({ name: "Late", dueDate: `${dayKey(-3)}T00:00:00.000Z`, status: TaskStatus.IN_PROGRESS });
    const soon = task({ name: "Soon", dueDate: `${dayKey(1)}T00:00:00.000Z` });
    const review = task({ name: "Review", status: TaskStatus.IN_REVIEW });
    const later = task({ name: "Later" });
    const done = task({ name: "Done", status: TaskStatus.DONE });
    const theirs = task({ name: "Theirs", assigneeId: "m2" });
    const brief = buildHandoverBrief({
      memberId: "m1",
      tasks: [later, review, soon, late, done, theirs],
      comments: [],
      statusChanges: [moved(done, TaskStatus.DONE, 2)],
      memberNames: names,
      now: NOW,
    });
    expect(brief.memberName).toBe("Asha");
    expect(brief.openWork.map((t) => t.name)).toEqual(["Late", "Soon", "Review", "Later"]);
    expect(brief.needsAttention.map((t) => t.name)).toEqual(["Late", "Soon", "Review"]);
    expect(brief.counts).toMatchObject({ open: 4, overdue: 1, dueSoon: 1, inReview: 1 });
    expect(brief.recentlyCompleted.map((t) => t.name)).toEqual(["Done"]);
    expect(brief.candidateOwners.map((c) => c.memberName)).not.toContain("Asha");
  });

  it("finds unanswered questions and ignores answered ones", () => {
    const t = task({ name: "Payments" });
    const c = (id: string, authorId: string, content: string, ago: number, parentCommentId?: string) => ({
      id, taskId: t.id, authorId, authorName: authorId === "u1" ? "Asha" : "Ben", content, createdAt: daysAgo(ago), parentCommentId,
    });
    const brief = buildHandoverBrief({
      memberId: "m1",
      tasks: [t],
      comments: [
        c("q1", "u2", "Which payment provider are we using?", 6),
        c("q2", "u2", "Is the refund flow in scope?", 5),
        c("a2", "u1", "Yes, phase one.", 4, "q2"),
        c("q3", "u1", "Should we drop PayPal?", 3),
        c("a3", "u2", "Agreed, drop it.", 2),
        c("n1", "u2", "See https://example.com/?a=1", 1),
      ],
      statusChanges: [],
      memberNames: names,
      now: NOW,
    });
    expect(brief.unansweredQuestions.map((q) => q.commentId)).toEqual(["q1"]);
    expect(brief.unansweredQuestions[0]).toMatchObject({ taskName: "Payments", daysOpen: 6 });
    expect(brief.openWork[0].flags).toContain("unanswered-question");
    expect(brief.recentDiscussion[0].excerpt).toContain("example.com");
  });

  it("recognises questions without being fooled by URLs or code", () => {
    expect(looksLikeQuestion("Can we ship Friday?")).toBe(true);
    expect(looksLikeQuestion("Use `a?.b` here")).toBe(false);
    expect(looksLikeQuestion("Docs: https://x.dev/page?id=3")).toBe(false);
  });
});
