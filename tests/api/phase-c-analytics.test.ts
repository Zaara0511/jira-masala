import { describe, expect, it } from "vitest";

import { computeWorkloadScore } from "@/features/ai/server/tools";
import { TaskStatus } from "@/features/tasks/types";
import { computeTaskAnalytics } from "@/lib/analytics";

import { call, seedProject, seedTask, seedTwoWorkspaces, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

const NOW = new Date("2026-12-15T06:00:00Z");

describe("BUG-07: dashboard cards show all-time totals", () => {
  it("counts stories created in earlier months, including old overdue ones", () => {
    const tasks = [
      { status: "TODO", assigneeId: "me", dueDate: "2025-03-01", $createdAt: "2025-02-01T10:00:00.000+00:00" },
      { status: "TODO", assigneeId: "other", dueDate: "2025-04-01", $createdAt: "2025-02-02T10:00:00.000+00:00" },
      { status: "DONE", assigneeId: "me", dueDate: "2025-04-01", $createdAt: "2025-02-03T10:00:00.000+00:00" },
      { status: "IN_PROGRESS", assigneeId: "me", dueDate: "2027-01-01", $createdAt: "2026-12-10T10:00:00.000+00:00" },
    ];
    const a = computeTaskAnalytics(tasks, "me", { timeZone: "UTC", now: NOW });
    expect(a).toMatchObject({
      taskCount: 4,
      assignedTaskCount: 3,
      completedTaskCount: 1,
      incompleteTaskCount: 3,
      overdueTaskCount: 2,
      // Trend: created this month (1) minus last month (0).
      taskDifference: 1,
    });
  });

  it("returns the totals from the API for a workspace with only old stories", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    for (let i = 0; i < 30; i++) {
      seedTask(
        { workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, dueDate: "2025-01-10" },
        { createdAt: new Date("2025-01-01T00:00:00Z") },
      );
    }
    const res = await call(`/api/workspaces/${a.workspace.$id}/analytics`, { session: alice.session });
    expect(res.status).toBe(200);
    // 30 old + the fixture's 1 = 31, beyond Appwrite's default page of 25.
    expect(res.body.data.taskCount).toBe(31);
    expect(res.body.data.overdueTaskCount).toBe(30);

    const project = await call(`/api/projects/${projectA.$id}/analytics`, { session: alice.session });
    expect(project.body.data.taskCount).toBe(31);
  });
});

describe("BUG-09: an empty project is not 100% complete or healthy", () => {
  it("reports isEmpty with 0% completion", async () => {
    const alice = seedUser("Alice");
    const { workspace } = seedWorkspace("WS", alice.user);
    const project = seedProject(workspace.$id, "Empty");
    const res = await call(`/api/projects/${project.$id}/health?workspaceId=${workspace.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isEmpty: true, completionRate: 0, totalTasks: 0, healthStatus: "NO_STORIES" });
  });
});

describe("BUG-10: health status counts match the board columns", () => {
  it("does not count To Do stories as Backlog", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces(); // fixture task is TODO
    const base = { workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id };
    for (let i = 0; i < 3; i++) seedTask({ ...base, status: "TODO" });
    seedTask({ ...base, status: "IN_PROGRESS" });
    seedTask({ ...base, status: "IN_REVIEW" });

    const res = await call(`/api/projects/${projectA.$id}/health?workspaceId=${a.workspace.$id}`, { session: alice.session });
    const d = res.body.data;
    expect(d.backlogTasks).toBe(0);
    expect(d.statusDistribution).toEqual({ backlog: 0, todo: 4, inProgress: 1, inReview: 1, done: 0 });
  });
});

describe("BUG-11: workload threshold and messaging", () => {
  const sevenActive = () => {
    // 7 active stories, weight 3 each = 21; 1 overdue (+4); 3 due within 3 days (+6); 0.5 × 7 = 3.5.
    const tasks = [
      { status: TaskStatus.TODO, weight: 3, dueDate: "2026-12-10" }, // overdue
      { status: TaskStatus.TODO, weight: 3, dueDate: "2026-12-15" }, // today → upcoming
      { status: TaskStatus.TODO, weight: 3, dueDate: "2026-12-16" },
      { status: TaskStatus.TODO, weight: 3, dueDate: "2026-12-18" },
      { status: TaskStatus.TODO, weight: 3, dueDate: "2027-02-01" },
      { status: TaskStatus.TODO, weight: 3, dueDate: "2027-02-01" },
      { status: TaskStatus.TODO, weight: 3, dueDate: "2027-02-01" },
    ];
    return tasks;
  };

  it("keeps the documented formula and classifies 34.5 as Medium, not overloaded", () => {
    const score = computeWorkloadScore(sevenActive(), NOW, "UTC");
    expect(score).toMatchObject({ activeWeight: 21, overdueTasks: 1, upcomingDeadlineTasks: 3, activeTasks: 7 });
    expect(score.workloadScore).toBe(34.5);
    expect(score.workloadLevel).toBe("Medium");
  });

  it("classifies exactly 35 as High", () => {
    const tasks = [...sevenActive().slice(0, 6), { status: TaskStatus.TODO, weight: 3.5, dueDate: "2027-02-01" }];
    expect(computeWorkloadScore(tasks, NOW, "UTC")).toMatchObject({ workloadScore: 35, workloadLevel: "High" });
  });

  it("does not flag the 34.5 member in Project Health, and never compares a lone member with themselves", async () => {
    const alice = seedUser("Alice");
    const { workspace, member } = seedWorkspace("WS", alice.user);
    const project = seedProject(workspace.$id);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date());
    const add = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
    const dues = [add(-5), add(0), add(1), add(3), add(60), add(60), add(60)];
    for (const dueDate of dues) seedTask({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, weight: 3, dueDate });

    const res = await call(`/api/projects/${project.$id}/health?workspaceId=${workspace.$id}`, { session: alice.session, headers: { "x-timezone": "UTC" } });
    const d = res.body.data;
    expect(d.memberWorkloads[0].workloadScore).toBe(34.5);
    expect(d.overloadedMemberCount).toBe(0);
    expect(d.risks.find((r: { type: string }) => r.type === "OVERLOADED_MEMBER")).toBeUndefined();

    // Push Alice over the threshold: the message must not mention a "team average" of herself.
    seedTask({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: member.$id, weight: 5, dueDate: add(60) });
    const res2 = await call(`/api/projects/${project.$id}/health?workspaceId=${workspace.$id}`, { session: alice.session, headers: { "x-timezone": "UTC" } });
    const risk = res2.body.data.risks.find((r: { type: string }) => r.type === "OVERLOADED_MEMBER");
    expect(risk.description).toContain("overload threshold of 35");
    expect(risk.description).not.toContain("team average");
  });
});
