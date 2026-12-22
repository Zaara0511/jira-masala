/**
 * Project Health Engine
 *
 * Deterministic analysis of project health, risk detection, and
 * actionable recommendations. The AI (Gemini) is NOT used here —
 * every metric and risk is calculated from real Appwrite data.
 *
 * Workload scoring REUSES the exact computeWorkloadScore() from
 * Task 1 (src/features/ai/server/tools.ts).  No duplicate formula.
 */

import { Query, type Databases } from "node-appwrite";
import {
  DATABASE_ID,
  TASKS_ID,
  MEMBERS_ID,
  PROJECTS_ID,
} from "@/config";
import { TaskPriority as TaskPriorityLevel, TaskStatus } from "@/features/tasks/types";
import { estimateOf, hasEstimate, isHighPriority, PRIORITY_LABEL, PRIORITY_RANK, priorityOf } from "@/lib/story-scales";
import { createAdminClient } from "@/lib/appwrite";
import { diffDateKeys, toDateKey, todayKey, type DateKey } from "@/lib/dates";
import { listAllDocuments } from "@/lib/server/documents";
import {
  computeWorkloadScore,
  DUE_SOON_DAYS,
  WORKLOAD_LEVEL_HIGH_THRESHOLD,
  type WorkloadTaskInput,
} from "./tools";

// ─── Types ───────────────────────────────────────────────────────

export type HealthStatus = "HEALTHY" | "GOOD" | "AT_RISK" | "CRITICAL" | "SEVERE" | "NO_STORIES";
export type RiskSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RiskType =
  | "OVERDUE_TASKS"
  | "DEADLINE_PRESSURE"
  | "WORKLOAD_IMBALANCE"
  | "HIGH_PRIORITY_BACKLOG"
  | "OVERLOADED_MEMBER"
  | "STALLED_TASKS";

export interface ProjectRisk {
  type: RiskType;
  severity: RiskSeverity;
  title: string;
  description: string;
  affectedTaskNames: string[];
  affectedMemberNames: string[];
  metric: number;
  recommendation: string;
}

export interface MemberWorkloadSummary {
  memberName: string;
  activeTasks: number;
  totalWeight: number;
  overdueTasks: number;
  upcomingDeadlines: number;
  workloadScore: number;
  workloadLevel: string;
  /** percentage of the project's open estimate points this member owns */
  weightShare: number;
}

export interface TaskPriority {
  taskName: string;
  status: TaskStatus;
  dueDate: string | null;
  /** Story priority (separate field since Phase 1). */
  priority: TaskPriorityLevel;
  /** Estimate in points; null when the story has none. */
  estimate: number | null;
  assigneeName: string;
  priorityScore: number;
  reasons: string[];
}

export interface StatusDistribution {
  backlog: number;
  todo: number;
  inProgress: number;
  inReview: number;
  done: number;
}

export interface ProjectHealthResult {
  projectName: string;
  /** BUG-09: true when the project has no stories; scores are not meaningful. */
  isEmpty: boolean;
  healthScore: number;
  healthStatus: HealthStatus;
  completionRate: number;
  totalTasks: number;
  completedTasks: number;
  /** Stories in IN_PROGRESS or IN_REVIEW. */
  activeTasks: number;
  /** BUG-10: stories in the BACKLOG column only (matches the Kanban board). */
  backlogTasks: number;
  overdueTaskCount: number;
  dueTodayTaskCount: number;
  dueSoonTaskCount: number;
  highPriorityPendingCount: number;
  statusDistribution: StatusDistribution;
  risks: ProjectRisk[];
  memberWorkloads: MemberWorkloadSummary[];
  priorityRecommendations: TaskPriority[];
  overloadedMemberCount: number;
  workloadImbalance: boolean;
  averageWorkloadScore: number;
}

// ─── Helpers ─────────────────────────────────────────────────────

/** Calendar days from `today` to the task's due date (negative = overdue). */
function daysUntilDue(dueDate: string | undefined, today: DateKey): number | null {
  const key = toDateKey(dueDate);
  return key ? diffDateKeys(key, today) : null;
}

function healthStatusFromScore(score: number): HealthStatus {
  if (score >= 90) return "HEALTHY";
  if (score >= 75) return "GOOD";
  if (score >= 50) return "AT_RISK";
  if (score >= 25) return "CRITICAL";
  return "SEVERE";
}

// ─── Interfaces for raw Appwrite docs ────────────────────────────

interface RawTask {
  $id: string;
  $createdAt: string;
  $updatedAt: string;
  name: string;
  status: TaskStatus;
  workspaceId: string;
  assigneeId: string;
  projectId: string;
  dueDate?: string;
  weight?: number;
  priority?: string;
  description?: string;
}

interface RawMember {
  $id: string;
  userId: string;
  role: string;
  workspaceId: string;
}

interface RawProject {
  $id: string;
  name: string;
  workspaceId: string;
}

// ─── Main Engine ─────────────────────────────────────────────────

export interface AnalyzeOptions {
  /** The user's IANA timezone; decides what "today" is. Defaults to UTC. */
  timeZone?: string;
  /** Reference time, injectable for tests. */
  now?: Date;
}

export async function analyzeProjectHealth(
  databases: Databases,
  workspaceId: string,
  projectId: string,
  options: AnalyzeOptions = {},
): Promise<ProjectHealthResult> {
  // Since Phase 1: "high priority" means the priority field (High or
  // Urgent), and size means the estimate. They used to share `weight`.

  // ── 1. Fetch data ──────────────────────────────────────────────

  const [projectDoc, taskDocs, memberDocs] = await Promise.all([
    databases.getDocument(
      DATABASE_ID,
      PROJECTS_ID,
      projectId
    ) as unknown as Promise<RawProject>,
    listAllDocuments(databases, TASKS_ID, [
      Query.equal("projectId", projectId),
      Query.equal("workspaceId", workspaceId),
    ]),
    listAllDocuments(databases, MEMBERS_ID, [
      Query.equal("workspaceId", workspaceId),
    ]),
  ]);

  const tasks = taskDocs as unknown as RawTask[];
  const members = memberDocs as unknown as RawMember[];

  // Resolve member names via admin client
  const { users: usersAdmin } = await createAdminClient();
  const memberNameMap = new Map<string, string>();
  await Promise.all(
    members.map(async (m) => {
      try {
        const u = await usersAdmin.get(m.userId);
        memberNameMap.set(m.$id, u.name || u.email);
      } catch {
        memberNameMap.set(m.$id, "Unknown");
      }
    }),
  );

  const memberName = (id: string) => memberNameMap.get(id) || "Unassigned";

  // ── 2. Date-aware classification ───────────────────────────────

  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? "UTC";
  const today = todayKey(timeZone, now);
  const due = (t: RawTask) => daysUntilDue(t.dueDate, today);

  const completedStatuses: TaskStatus[] = [TaskStatus.DONE];
  const activeStatuses: TaskStatus[] = [TaskStatus.IN_PROGRESS, TaskStatus.IN_REVIEW];
  const backlogStatuses: TaskStatus[] = [TaskStatus.BACKLOG, TaskStatus.TODO];

  const completedTasks = tasks.filter((t) => completedStatuses.includes(t.status));
  const incompleteTasks = tasks.filter((t) => !completedStatuses.includes(t.status));
  const activeTasks = tasks.filter((t) => activeStatuses.includes(t.status));
  // Not started yet (BACKLOG + TODO); used for the high-priority backlog risk.
  const notStartedTasks = tasks.filter((t) => backlogStatuses.includes(t.status));
  const backlogColumnTasks = tasks.filter((t) => t.status === TaskStatus.BACKLOG);

  const overdueTasks = incompleteTasks.filter((t) => {
    const d = due(t);
    return d !== null && d < 0;
  });

  const dueTodayTasks = incompleteTasks.filter((t) => due(t) === 0);

  const dueSoonTasks = incompleteTasks.filter((t) => {
    const d = due(t);
    return d !== null && d > 0 && d <= DUE_SOON_DAYS;
  });

  const highPriorityPending = incompleteTasks.filter(
    (t) => isHighPriority(t),
  );

  const statusDistribution: StatusDistribution = {
    backlog: tasks.filter((t) => t.status === TaskStatus.BACKLOG).length,
    todo: tasks.filter((t) => t.status === TaskStatus.TODO).length,
    inProgress: tasks.filter((t) => t.status === TaskStatus.IN_PROGRESS).length,
    inReview: tasks.filter((t) => t.status === TaskStatus.IN_REVIEW).length,
    done: completedTasks.length,
  };

  const totalTasks = tasks.length;
  // BUG-09: an empty project is not "100% complete".
  const completionRate = totalTasks > 0 ? (completedTasks.length / totalTasks) * 100 : 0;

  // ── 3. Workload per member – reuse Task 1's computeWorkloadScore ──

  const tasksByAssignee = new Map<string, RawTask[]>();
  for (const t of incompleteTasks) {
    if (!t.assigneeId) continue;
    const list = tasksByAssignee.get(t.assigneeId) || [];
    list.push(t);
    tasksByAssignee.set(t.assigneeId, list);
  }

  // Same unestimated default as the workload engine (DEFAULT_ESTIMATE).
  const totalProjectWeight = incompleteTasks.reduce((s, t) => s + estimateOf(t), 0);

  const memberWorkloads: MemberWorkloadSummary[] = members.map((m) => {
    const memberTasks = tasksByAssignee.get(m.$id) || [];

    // Map to WorkloadTaskInput for reuse with computeWorkloadScore
    const taskInputs: WorkloadTaskInput[] = memberTasks.map((t) => ({
      status: t.status,
      dueDate: t.dueDate,
      weight: t.weight,
    }));

    const wl = computeWorkloadScore(taskInputs, now, timeZone);

    return {
      memberName: memberName(m.$id),
      activeTasks: wl.activeTasks,
      totalWeight: wl.activeWeight,
      overdueTasks: wl.overdueTasks,
      upcomingDeadlines: wl.upcomingDeadlineTasks,
      workloadScore: wl.workloadScore,
      workloadLevel: wl.workloadLevel,
      weightShare: totalProjectWeight > 0
        ? Math.round((wl.activeWeight / totalProjectWeight) * 100)
        : 0,
    };
  });

  const avgWorkload =
    memberWorkloads.length > 0
      ? memberWorkloads.reduce((s, w) => s + w.workloadScore, 0) / memberWorkloads.length
      : 0;

  // Same classification as computeWorkloadScore (exact score, BUG-11).
  const overloadedMembers = memberWorkloads.filter((w) => w.workloadLevel === "High");

  const hasImbalance =
    memberWorkloads.length > 1 &&
    Math.max(...memberWorkloads.map((w) => w.workloadScore)) > avgWorkload * 1.5;

  // ── 4. Health Score (deterministic) ────────────────────────────
  //
  // Base = 100, with deductions for various risk factors.
  // Each factor has a maximum deduction to avoid the score going
  // excessively negative from a single issue.
  //
  let score = 100;

  // 4a. Completion penalty: up to -15 for low completion
  if (totalTasks > 0) {
    const completionPenalty = Math.min(15, (1 - completionRate / 100) * 15);
    score -= completionPenalty;
  }

  // 4b. Overdue penalty: -5 per overdue task, max -25
  score -= Math.min(25, overdueTasks.length * 5);

  // 4c. Deadline pressure: -3 per due-soon task, max -15
  score -= Math.min(15, dueSoonTasks.length * 3);

  // 4d. High-priority pending: -2 per high-priority incomplete task, max -15
  score -= Math.min(15, highPriorityPending.length * 2);

  // 4e. Overloaded members: -5 per overloaded member, max -10
  score -= Math.min(10, overloadedMembers.length * 5);

  // 4f. Workload imbalance: -5
  if (hasImbalance) score -= 5;

  // 4g. Due today pressure: -2 per task due today, max -10
  score -= Math.min(10, dueTodayTasks.length * 2);

  // Clamp to [0, 100]
  const isEmpty = totalTasks === 0;
  const healthScore = isEmpty ? 0 : Math.max(0, Math.min(100, Math.round(score)));
  const healthStatus: HealthStatus = isEmpty ? "NO_STORIES" : healthStatusFromScore(healthScore);

  // ── 5. Risk Detection ─────────────────────────────────────────

  const risks: ProjectRisk[] = [];

  // 5a. Overdue tasks
  if (overdueTasks.length > 0) {
    const highOverdue = overdueTasks.filter((t) => isHighPriority(t));
    const severity: RiskSeverity =
      highOverdue.length >= 3 ? "CRITICAL" : overdueTasks.length >= 3 ? "HIGH" : "MEDIUM";

    risks.push({
      type: "OVERDUE_TASKS",
      severity,
      title: `${overdueTasks.length} ${overdueTasks.length > 1 ? "stories" : "story"} overdue`,
      description: `${overdueTasks.length} ${overdueTasks.length > 1 ? "stories are" : "story is"} past ${overdueTasks.length > 1 ? "their" : "its"} due date and still incomplete.`,
      affectedTaskNames: overdueTasks.map((t) => t.name),
      affectedMemberNames: Array.from(
        new Set(overdueTasks.map((t) => memberName(t.assigneeId)))
      ),
      metric: overdueTasks.length,
      recommendation:
        overdueTasks.length >= 3
          ? "Prioritize overdue high-priority stories before taking on new work."
          : "Address the overdue story as soon as possible.",
    });
  }

  // 5b. Deadline pressure
  const urgentSoon = [...dueTodayTasks, ...dueSoonTasks];
  const highPrioritySoon = urgentSoon.filter((t) => isHighPriority(t));
  if (urgentSoon.length > 0) {
    const severity: RiskSeverity =
      highPrioritySoon.length >= 3 ? "CRITICAL" : highPrioritySoon.length >= 1 ? "HIGH" : "MEDIUM";

    risks.push({
      type: "DEADLINE_PRESSURE",
      severity,
      title: `${urgentSoon.length} ${urgentSoon.length > 1 ? "stories" : "story"} due within ${DUE_SOON_DAYS} days`,
      description: `${highPrioritySoon.length} high-priority and ${urgentSoon.length - highPrioritySoon.length} other ${urgentSoon.length > 1 ? "stories are" : "story is"} due within the next ${DUE_SOON_DAYS} days.`,
      affectedTaskNames: urgentSoon.map((t) => t.name),
      affectedMemberNames: Array.from(
        new Set(urgentSoon.map((t) => memberName(t.assigneeId)))
      ),
      metric: urgentSoon.length,
      recommendation: `Focus the team on high-priority stories due within the next ${DUE_SOON_DAYS} days.`,
    });
  }

  // 5c. Overloaded members
  for (const ol of overloadedMembers) {
    risks.push({
      type: "OVERLOADED_MEMBER",
      severity: ol.workloadScore > 60 ? "HIGH" : "MEDIUM",
      title: `${ol.memberName} is overloaded`,
      // BUG-11: compare with the threshold; mention the team average only
      // when there is a team to compare with and the member is above it.
      description:
        `${ol.memberName} currently has ${ol.activeTasks} active stories with a workload score of ${ol.workloadScore}, ` +
        `at or above the overload threshold of ${WORKLOAD_LEVEL_HIGH_THRESHOLD}.` +
        (memberWorkloads.length > 1 && ol.workloadScore > avgWorkload
          ? ` The team average is ${Math.round(avgWorkload * 10) / 10}.`
          : ""),
      affectedTaskNames: (tasksByAssignee.get(
        members.find((m2) => memberName(m2.$id) === ol.memberName)?.$id ?? ""
      ) || []).map((t) => t.name).slice(0, 5),
      affectedMemberNames: [ol.memberName],
      metric: ol.workloadScore,
      recommendation: `Consider redistributing suitable stories from ${ol.memberName} to team members with available capacity.`,
    });
  }

  // 5d. Workload imbalance
  if (hasImbalance && memberWorkloads.length > 1) {
    const mostLoaded = memberWorkloads.reduce((a, b) =>
      a.workloadScore > b.workloadScore ? a : b,
    );
    const severity: RiskSeverity = mostLoaded.weightShare > 60 ? "HIGH" : "MEDIUM";

    risks.push({
      type: "WORKLOAD_IMBALANCE",
      severity,
      title: "Workload is unevenly distributed",
      description: `${mostLoaded.memberName} owns ${mostLoaded.weightShare}% of the project's active story estimate. The team average workload score is ${Math.round(avgWorkload * 10) / 10}, but ${mostLoaded.memberName}'s score is ${mostLoaded.workloadScore}.`,
      affectedTaskNames: [],
      affectedMemberNames: [mostLoaded.memberName],
      metric: mostLoaded.weightShare,
      recommendation: "Redistribute lower-priority stories to team members with lighter workload.",
    });
  }

  // 5e. High-priority backlog
  const highPriorityInBacklog = notStartedTasks.filter(
    (t) => isHighPriority(t),
  );
  if (highPriorityInBacklog.length >= 2) {
    const severity: RiskSeverity = highPriorityInBacklog.length >= 5 ? "HIGH" : "MEDIUM";

    risks.push({
      type: "HIGH_PRIORITY_BACKLOG",
      severity,
      title: `${highPriorityInBacklog.length} high-priority stories still in backlog`,
      description: `${highPriorityInBacklog.length} high-priority ${highPriorityInBacklog.length > 1 ? "stories remain" : "story remains"} in backlog/todo status and ha${highPriorityInBacklog.length > 1 ? "ve" : "s"} not been started.`,
      affectedTaskNames: highPriorityInBacklog.map((t) => t.name),
      affectedMemberNames: Array.from(
        new Set(highPriorityInBacklog.map((t) => memberName(t.assigneeId)))
      ),
      metric: highPriorityInBacklog.length,
      recommendation: "Move high-priority backlog stories into active status and assign them to available team members.",
    });
  }

  // 5f. Stalled tasks (tasks unchanged for > 7 days in a non-completed status)
  const STALL_THRESHOLD_DAYS = 7;
  const stalledTasks = incompleteTasks.filter((t) => {
    if (!t.$updatedAt) return false;
    if (t.status === TaskStatus.BACKLOG) return false; // backlog is expected to be idle
    const lastUpdate = todayKey(timeZone, new Date(t.$updatedAt));
    return diffDateKeys(today, lastUpdate) >= STALL_THRESHOLD_DAYS;
  });

  if (stalledTasks.length > 0) {
    risks.push({
      type: "STALLED_TASKS",
      severity: stalledTasks.length >= 3 ? "HIGH" : "MEDIUM",
      title: `${stalledTasks.length} ${stalledTasks.length > 1 ? "stories appear" : "story appears"} to have stalled`,
      description: `${stalledTasks.length} ${stalledTasks.length > 1 ? "stories have" : "story has"} not been updated in over ${STALL_THRESHOLD_DAYS} days while in an active status.`,
      affectedTaskNames: stalledTasks.map((t) => t.name),
      affectedMemberNames: Array.from(
        new Set(stalledTasks.map((t) => memberName(t.assigneeId)))
      ),
      metric: stalledTasks.length,
      recommendation: "Review stalled stories to determine if they are blocked, deprioritized, or need reassignment.",
    });
  }

  // Sort risks by severity
  const severityOrder: Record<RiskSeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  risks.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  // ── 6. Priority Recommendations ───────────────────────────────
  //
  // Deterministic priority score for each incomplete task.
  //   priorityScore = urgencyScore * priorityFactor
  //   priorityFactor = 1 + 0.5 * rank (No priority 1 … Urgent 3)
  //
  // Before Phase 1 this multiplied by `weight`, so bigger stories looked
  // more important. Size is an estimate, not a priority, and no longer
  // inflates the ranking.
  const priorityRecommendations: TaskPriority[] = incompleteTasks
    .map((t) => {
      const priority = priorityOf(t);
      const reasons: string[] = [];
      let urgency = 1;

      const d = due(t);

      // Overdue penalty
      if (d !== null && d < 0) {
        const daysOverdue = -d;
        urgency += 3 + Math.min(daysOverdue * 0.5, 5);
        reasons.push(`Overdue by ${daysOverdue} day${daysOverdue > 1 ? "s" : ""}`);
      }

      // Due today
      if (d === 0) {
        urgency += 2.5;
        reasons.push("Due today");
      }

      // Due soon
      if (d !== null && d > 0 && d <= DUE_SOON_DAYS) {
        urgency += 1.5;
        reasons.push(`Due in ${d} day${d > 1 ? "s" : ""}`);
      }

      // In-progress boost (already started = should finish)
      if (t.status === TaskStatus.IN_PROGRESS) {
        urgency += 0.5;
        reasons.push("Currently in progress");
      }

      if (isHighPriority(t)) {
        reasons.push(`${PRIORITY_LABEL[priority]} priority`);
      }

      const priorityFactor = 1 + 0.5 * PRIORITY_RANK[priority];
      const priorityScore = Math.round(urgency * priorityFactor * 100) / 100;

      return {
        taskName: t.name,
        status: t.status,
        dueDate: toDateKey(t.dueDate),
        priority,
        estimate: hasEstimate(t) ? t.weight! : null,
        assigneeName: memberName(t.assigneeId),
        priorityScore,
        reasons,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 10); // top 10

  // ── 7. Assemble result ─────────────────────────────────────────

  return {
    projectName: projectDoc.name,
    isEmpty,
    healthScore,
    healthStatus,
    completionRate: Math.round(completionRate * 10) / 10,
    totalTasks,
    completedTasks: completedTasks.length,
    activeTasks: activeTasks.length,
    backlogTasks: backlogColumnTasks.length,
    overdueTaskCount: overdueTasks.length,
    dueTodayTaskCount: dueTodayTasks.length,
    dueSoonTaskCount: dueSoonTasks.length,
    highPriorityPendingCount: highPriorityPending.length,
    statusDistribution,
    risks,
    memberWorkloads,
    priorityRecommendations,
    overloadedMemberCount: overloadedMembers.length,
    workloadImbalance: hasImbalance,
    averageWorkloadScore: Math.round(avgWorkload * 100) / 100,
  };
}
