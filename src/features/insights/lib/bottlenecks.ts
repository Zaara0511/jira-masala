import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, todayKey, type DateKey } from "@/lib/dates";
import { computeWorkloadScore, DUE_SOON_DAYS, DEFAULT_TASK_WEIGHT } from "@/lib/workload";

import {
  indexStatusChanges,
  isOpen,
  statusAge,
  type InsightTask,
  type StatusChange,
  type TimeSource,
} from "./flow";

/**
 * Bottleneck Detective.
 *
 * Finds where work is piling up, using only facts the app records: story
 * status, assignee, due date, weight and the status-change history in the
 * activity log. Every finding lists its evidence and the stories involved.
 *
 * What it deliberately does NOT claim:
 * - dependencies between stories (they are not stored), so it never says
 *   "X is blocking Y";
 * - causes it cannot see (e.g. "the reviewer is on holiday"). It describes
 *   where work is waiting and suggests an action; people decide why.
 */

export type BottleneckKind =
  | "REVIEW_QUEUE"
  | "STALLED_IN_PROGRESS"
  | "OVERDUE_CONCENTRATION"
  | "WORK_CONCENTRATION"
  | "NOT_STARTED_BUT_DUE"
  | "ORPHANED_ASSIGNEE";

export type BottleneckSeverity = "HIGH" | "MEDIUM" | "LOW";

export interface BottleneckTask {
  id: string;
  name: string;
  status: TaskStatus;
  assigneeName: string;
  dueDate: DateKey | null;
  /** Days in the current status; null when not relevant to the finding. */
  daysInStatus: number | null;
  timeSource: TimeSource | null;
}

export interface Bottleneck {
  kind: BottleneckKind;
  severity: BottleneckSeverity;
  title: string;
  /** Facts that support the finding, each one checkable in the app. */
  evidence: string[];
  /** What is likely to happen if nothing changes (an estimate, not a fact). */
  consequence: string;
  suggestedAction: string;
  tasks: BottleneckTask[];
  /** Members the finding is about, if any. */
  memberNames: string[];
  /**
   * `measured` when every duration came from recorded history or creation
   * time; `approximate` when a last-update time had to stand in.
   */
  confidence: "measured" | "approximate";
}

export interface FlowSnapshot {
  open: number;
  byStatus: Record<TaskStatus, number>;
  overdue: number;
  dueSoon: number;
  /** Oldest wait in review, in days (null when the review column is empty). */
  oldestReviewWaitDays: number | null;
  /** Share of open stories whose time-in-status is exact. */
  historyCoverage: number;
}

export interface BottleneckReport {
  generatedAt: string;
  today: DateKey;
  snapshot: FlowSnapshot;
  bottlenecks: Bottleneck[];
  /** One-sentence plain-language summary of the top finding. */
  headline: string;
  /** What the analysis could not take into account. */
  limitations: string[];
}

export interface BottleneckInput {
  tasks: InsightTask[];
  statusChanges: StatusChange[];
  /** memberId → display name for members of the workspace. */
  memberNames: Map<string, string>;
  now?: Date;
  timeZone?: string;
}

/** Tunable thresholds, exported for tests and documentation. */
export const BOTTLENECK_RULES = {
  /** A review queue needs at least this many stories to count. */
  reviewQueueMin: 2,
  /** ...and either outnumbers in-progress work or someone waited this long. */
  reviewWaitDays: 3,
  /** In progress with no status change for this many days = stalled. */
  stalledDays: 7,
  /** A member holding this many overdue stories is a concentration. */
  overdueConcentrationMin: 2,
  /** Share of all open weight held by one member (with others available). */
  workConcentrationShare: 0.5,
  /** ...only when there is enough open weight for the share to matter. */
  workConcentrationMinWeight: 10,
} as const;

const SEVERITY_RANK: Record<BottleneckSeverity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function detectBottlenecks(input: BottleneckInput): BottleneckReport {
  const now = input.now ?? new Date();
  const today = todayKey(input.timeZone ?? "UTC", now);
  const changesByTask = indexStatusChanges(input.statusChanges);
  const nameOf = (memberId: string) => input.memberNames.get(memberId) ?? "Former member";

  const open = input.tasks.filter(isOpen);
  const dueIn = (t: InsightTask) => {
    const key = toDateKey(t.dueDate ?? undefined);
    return key ? diffDateKeys(key, today) : null;
  };
  const isOverdue = (t: InsightTask) => {
    const d = dueIn(t);
    return d !== null && d < 0;
  };
  const isDueSoon = (t: InsightTask) => {
    const d = dueIn(t);
    return d !== null && d >= 0 && d <= DUE_SOON_DAYS;
  };

  const ages = new Map(open.map((t) => [t.id, statusAge(t, changesByTask, now)]));
  const view = (t: InsightTask, withAge = true): BottleneckTask => {
    const age = ages.get(t.id);
    return {
      id: t.id,
      name: t.name,
      status: t.status,
      assigneeName: nameOf(t.assigneeId),
      dueDate: toDateKey(t.dueDate ?? undefined),
      daysInStatus: withAge && age ? age.days : null,
      timeSource: withAge && age ? age.source : null,
    };
  };
  const confidenceOf = (tasks: InsightTask[]): Bottleneck["confidence"] =>
    tasks.some((t) => ages.get(t.id)?.source === "updated") ? "approximate" : "measured";

  const byStatus = {
    [TaskStatus.BACKLOG]: 0,
    [TaskStatus.TODO]: 0,
    [TaskStatus.IN_PROGRESS]: 0,
    [TaskStatus.IN_REVIEW]: 0,
    [TaskStatus.DONE]: 0,
  } as Record<TaskStatus, number>;
  for (const t of input.tasks) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;

  const findings: Bottleneck[] = [];

  // ── 1. Review queue ────────────────────────────────────────────
  const inReview = open
    .filter((t) => t.status === TaskStatus.IN_REVIEW)
    .sort((a, b) => (ages.get(b.id)?.days ?? 0) - (ages.get(a.id)?.days ?? 0));
  const oldestReviewWait = inReview.length ? ages.get(inReview[0].id)?.days ?? 0 : null;
  const inProgressCount = byStatus[TaskStatus.IN_PROGRESS];
  if (
    inReview.length >= BOTTLENECK_RULES.reviewQueueMin &&
    (inReview.length > inProgressCount || (oldestReviewWait ?? 0) >= BOTTLENECK_RULES.reviewWaitDays)
  ) {
    const urgent = inReview.filter((t) => isOverdue(t) || isDueSoon(t));
    const evidence = [
      `${plural(inReview.length, "story", "stories")} waiting in review, against ${plural(inProgressCount, "story", "stories")} in progress.`,
      `The oldest has been in review for ${plural(oldestReviewWait ?? 0, "day")} ("${inReview[0].name}").`,
    ];
    if (urgent.length) {
      evidence.push(`${plural(urgent.length, "of them is", "of them are")} overdue or due within ${DUE_SOON_DAYS} days.`);
    }
    findings.push({
      kind: "REVIEW_QUEUE",
      severity: urgent.length > 0 || (oldestReviewWait ?? 0) >= BOTTLENECK_RULES.stalledDays ? "HIGH" : "MEDIUM",
      title: "Work is waiting for review",
      evidence,
      consequence: "Finished work cannot ship until it is reviewed, so delivery dates slip even though the building work is done.",
      suggestedAction: urgent.length
        ? `Review the ${plural(urgent.length, "urgent story", "urgent stories")} first, then agree a daily review slot.`
        : "Set aside review time before starting new work, oldest first.",
      tasks: inReview.map((t) => view(t)),
      memberNames: [],
      confidence: confidenceOf(inReview),
    });
  }

  // ── 2. Stalled in progress ─────────────────────────────────────
  const stalled = open
    .filter((t) => t.status === TaskStatus.IN_PROGRESS && (ages.get(t.id)?.days ?? 0) >= BOTTLENECK_RULES.stalledDays)
    .sort((a, b) => (ages.get(b.id)?.days ?? 0) - (ages.get(a.id)?.days ?? 0));
  if (stalled.length) {
    const longest = ages.get(stalled[0].id)?.days ?? 0;
    findings.push({
      kind: "STALLED_IN_PROGRESS",
      severity: stalled.some(isOverdue) || stalled.length >= 3 ? "HIGH" : "MEDIUM",
      title: `${plural(stalled.length, "story has", "stories have")} been in progress for ${BOTTLENECK_RULES.stalledDays}+ days`,
      evidence: [
        `No status change for at least ${BOTTLENECK_RULES.stalledDays} days on ${plural(stalled.length, "story", "stories")}.`,
        `Longest: "${stalled[0].name}", ${plural(longest, "day")} in progress (${nameOf(stalled[0].assigneeId)}).`,
      ],
      consequence: "Long-running work often hides an unanswered question or a story that is bigger than estimated.",
      suggestedAction: "Ask each owner what is in the way; split stories that are too large or move them back to To do.",
      tasks: stalled.map((t) => view(t)),
      memberNames: Array.from(new Set(stalled.map((t) => nameOf(t.assigneeId)))),
      confidence: confidenceOf(stalled),
    });
  }

  // ── 3. Overdue work concentrated on one person ─────────────────
  const overdue = open.filter(isOverdue);
  const overdueByMember = groupBy(overdue, (t) => t.assigneeId);
  for (const [memberId, items] of Array.from(overdueByMember.entries())) {
    if (!input.memberNames.has(memberId)) continue; // handled by ORPHANED_ASSIGNEE
    if (items.length < BOTTLENECK_RULES.overdueConcentrationMin) continue;
    const share = items.length / overdue.length;
    const memberTasks = open.filter((t) => t.assigneeId === memberId);
    const workload = computeWorkloadScore(
      memberTasks.map((t) => ({ status: t.status, dueDate: t.dueDate ?? undefined, weight: t.weight ?? undefined })),
      now,
      input.timeZone ?? "UTC",
    );
    findings.push({
      kind: "OVERDUE_CONCENTRATION",
      severity: items.length >= 3 || workload.workloadLevel === "High" ? "HIGH" : "MEDIUM",
      title: `${nameOf(memberId)} holds ${plural(items.length, "overdue story", "overdue stories")}`,
      evidence: [
        `${plural(items.length, "overdue story", "overdue stories")} assigned to ${nameOf(memberId)} (${Math.round(share * 100)}% of all overdue work here).`,
        `Workload score ${workload.workloadScore} (${workload.workloadLevel}) across ${plural(workload.activeTasks, "open story", "open stories")}.`,
      ],
      consequence: "Overdue work on one person tends to keep slipping while they juggle it with new work.",
      suggestedAction: "Agree which overdue story comes first, and move or re-date the rest with them.",
      tasks: items.map((t) => view(t, false)),
      memberNames: [nameOf(memberId)],
      confidence: "measured",
    });
  }

  // ── 4. Open work concentrated on one person ────────────────────
  const weightOf = (t: InsightTask) => t.weight ?? DEFAULT_TASK_WEIGHT;
  const totalWeight = open.reduce((sum, t) => sum + weightOf(t), 0);
  const knownMembers = Array.from(input.memberNames.keys());
  if (totalWeight >= BOTTLENECK_RULES.workConcentrationMinWeight && knownMembers.length > 1) {
    const weightByMember = new Map<string, number>();
    for (const t of open) weightByMember.set(t.assigneeId, (weightByMember.get(t.assigneeId) ?? 0) + weightOf(t));
    for (const [memberId, weight] of Array.from(weightByMember.entries())) {
      if (!input.memberNames.has(memberId)) continue;
      const share = weight / totalWeight;
      if (share < BOTTLENECK_RULES.workConcentrationShare) continue;
      const lightest = knownMembers
        .filter((id) => id !== memberId)
        .map((id) => ({ id, weight: weightByMember.get(id) ?? 0 }))
        .sort((a, b) => a.weight - b.weight)[0];
      findings.push({
        kind: "WORK_CONCENTRATION",
        severity: share >= 0.7 ? "HIGH" : "MEDIUM",
        title: `${Math.round(share * 100)}% of open work sits with ${nameOf(memberId)}`,
        evidence: [
          `${nameOf(memberId)} holds ${weight} of ${totalWeight} open weight points.`,
          `${nameOf(lightest.id)} holds ${lightest.weight}.`,
        ],
        consequence: "If this person is busy, away or blocked, most of the open work stops with them.",
        suggestedAction: "Check whether some of their not-started stories could move to someone with more room.",
        tasks: open
          .filter((t) => t.assigneeId === memberId && (t.status === TaskStatus.BACKLOG || t.status === TaskStatus.TODO))
          .map((t) => view(t, false)),
        memberNames: [nameOf(memberId)],
        confidence: "measured",
      });
    }
  }

  // ── 5. Not started but due ─────────────────────────────────────
  const notStartedDue = open.filter(
    (t) => (t.status === TaskStatus.BACKLOG || t.status === TaskStatus.TODO) && (isOverdue(t) || isDueSoon(t)),
  );
  if (notStartedDue.length) {
    const overdueCount = notStartedDue.filter(isOverdue).length;
    findings.push({
      kind: "NOT_STARTED_BUT_DUE",
      severity: overdueCount > 0 ? "HIGH" : notStartedDue.length >= 3 ? "MEDIUM" : "LOW",
      title: `${plural(notStartedDue.length, "story is", "stories are")} due but not started`,
      evidence: [
        `${plural(notStartedDue.length, "story", "stories")} still in Backlog or To do ${overdueCount ? `(${overdueCount} already overdue)` : `due within ${DUE_SOON_DAYS} days`}.`,
      ],
      consequence: "Work that has not started by its due date is very likely to miss it.",
      suggestedAction: "Start them now, or move the due dates so the plan matches reality.",
      tasks: notStartedDue.map((t) => view(t, false)),
      memberNames: Array.from(new Set(notStartedDue.map((t) => nameOf(t.assigneeId)))),
      confidence: "measured",
    });
  }

  // ── 6. Open work assigned to people who left ───────────────────
  const orphaned = open.filter((t) => !input.memberNames.has(t.assigneeId));
  if (orphaned.length) {
    findings.push({
      kind: "ORPHANED_ASSIGNEE",
      severity: orphaned.some((t) => isOverdue(t) || isDueSoon(t)) ? "HIGH" : "MEDIUM",
      title: `${plural(orphaned.length, "open story is", "open stories are")} assigned to someone no longer in the workspace`,
      evidence: [`${plural(orphaned.length, "story", "stories")} point at a member who has left or been removed.`],
      consequence: "Nobody is responsible for this work, so it will not move.",
      suggestedAction: "Reassign these stories to a current member.",
      tasks: orphaned.map((t) => view(t, false)),
      memberNames: [],
      confidence: "measured",
    });
  }

  findings.sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.tasks.length - a.tasks.length,
  );

  const exact = open.filter((t) => ages.get(t.id)?.source !== "updated").length;
  const snapshot: FlowSnapshot = {
    open: open.length,
    byStatus,
    overdue: overdue.length,
    dueSoon: open.filter(isDueSoon).length,
    oldestReviewWaitDays: oldestReviewWait,
    historyCoverage: open.length ? Math.round((exact / open.length) * 100) / 100 : 1,
  };

  const limitations = [
    "Dependencies between stories are not recorded, so knock-on effects between stories are not analysed.",
  ];
  if (snapshot.historyCoverage < 1) {
    limitations.push(
      "Some stories have no recorded entry into their current status; their time-in-status uses the last update time and is approximate.",
    );
  }

  return {
    generatedAt: now.toISOString(),
    today,
    snapshot,
    bottlenecks: findings,
    headline: headlineFor(findings, open.length),
    limitations,
  };
}

function headlineFor(findings: Bottleneck[], openCount: number): string {
  if (openCount === 0) return "There is no open work, so there is nothing to be stuck.";
  if (findings.length === 0) return "No bottleneck found: work is moving and no queue stands out.";
  const top = findings[0];
  const more = findings.length - 1;
  return `${top.title}.${more > 0 ? ` ${plural(more, "other issue")} found.` : ""}`;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k) ?? [];
    list.push(item);
    map.set(k, list);
  }
  return map;
}
