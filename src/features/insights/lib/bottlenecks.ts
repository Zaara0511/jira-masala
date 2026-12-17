import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, todayKey, type DateKey } from "@/lib/dates";
import { computeWorkloadScore, DUE_SOON_DAYS, DEFAULT_TASK_WEIGHT } from "@/lib/workload";

import { buildGraph, downstream, longestChains, type DependencyEdge } from "@/features/dependencies/lib/graph";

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
 * Dependencies come from the recorded "blocked by" links only
 * (docs/STORY_DEPENDENCY_ENGINE.md); a relationship that was never
 * recorded is never assumed.
 *
 * What it deliberately does NOT claim:
 * - causes it cannot see (e.g. "the reviewer is on holiday"). It describes
 *   where work is waiting and suggests an action; people decide why.
 */

export type BottleneckKind =
  | "BLOCKED_STORIES"
  | "KEY_BLOCKER"
  | "OVERDUE_BLOCKER"
  | "LONG_CHAIN"
  | "READY_NOT_STARTED"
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
  /** Recorded dependency edges (blocker must finish before blocked). */
  dependencies?: DependencyEdge[];
  /** Stories outside the scope referenced by dependencies (named, not counted). */
  contextTasks?: InsightTask[];
  now?: Date;
  timeZone?: string;
}

/** Tunable thresholds, exported for tests and documentation. */
export const BOTTLENECK_RULES = {
  /** A review queue needs at least this many stories to count. */
  reviewQueueMin: 2,
  /** ...and either outnumbers in-progress work or someone waited this long. */
  reviewWaitDays: 3,
  /** A story blocking at least this many unfinished stories is a key blocker. */
  keyBlockerMin: 2,
  /** A chain of at least this many unfinished stories is "long". */
  longChainMin: 3,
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

  // ── 0. Dependencies (recorded links only) ─────────────────────
  const openIds = new Set([...open, ...(input.contextTasks ?? []).filter(isOpen)].map((t) => t.id));
  const taskById = new Map([...(input.contextTasks ?? []), ...input.tasks].map((t) => [t.id, t]));
  const edges = (input.dependencies ?? []).filter((e) => taskById.has(e.blockerId) && taskById.has(e.blockedId));
  const depGraph = buildGraph(edges);
  const openBlockersOf = (id: string) => Array.from(depGraph.blockedBy.get(id) ?? []).filter((b) => openIds.has(b));
  const openDependentsOf = (id: string) => Array.from(depGraph.blocks.get(id) ?? []).filter((b) => openIds.has(b));
  const nameOfTask = (id: string) => taskById.get(id)?.name ?? "a story";

  // Stories waiting on unfinished work.
  const blockedStories = open.filter((t) => openBlockersOf(t.id).length > 0);
  if (blockedStories.length) {
    const urgent = blockedStories.filter((t) => isOverdue(t) || isDueSoon(t));
    const examples = blockedStories.slice(0, 3).map((t) => {
      const blockers = openBlockersOf(t.id).map(nameOfTask);
      return `"${t.name}" waits on ${blockers.map((b) => `"${b}"`).join(", ")}.`;
    });
    findings.push({
      kind: "BLOCKED_STORIES",
      severity: urgent.length > 0 ? "HIGH" : "MEDIUM",
      title: `${plural(blockedStories.length, "story is", "stories are")} blocked by unfinished work`,
      evidence: [
        `${plural(blockedStories.length, "open story has", "open stories have")} at least one unfinished blocker.`,
        ...examples,
        ...(urgent.length ? [`${plural(urgent.length, "of them is", "of them are")} overdue or due within ${DUE_SOON_DAYS} days.`] : []),
      ],
      consequence: "Blocked stories cannot finish until their blockers do, so their due dates depend on other people's work.",
      suggestedAction: "Finish or unblock the blockers first, or agree new dates for the blocked stories.",
      tasks: blockedStories.map((t) => view(t, false)),
      memberNames: Array.from(new Set(blockedStories.map((t) => nameOf(t.assigneeId)))),
      confidence: "measured",
    });
  }

  // Overdue stories that other work waits on.
  const overdueBlockers = open.filter((t) => isOverdue(t) && openDependentsOf(t.id).length > 0);
  for (const t of overdueBlockers) {
    const waiting = downstream(depGraph, t.id);
    const waitingOpen = Array.from(waiting.keys()).filter((id) => openIds.has(id));
    findings.push({
      kind: "OVERDUE_BLOCKER",
      severity: "HIGH",
      title: `Overdue "${t.name}" is holding up ${plural(waitingOpen.length, "story", "stories")}`,
      evidence: [
        `"${t.name}" (${nameOf(t.assigneeId)}) is past its due date ${toDateKey(t.dueDate ?? undefined)} and not finished.`,
        `${plural(openDependentsOf(t.id).length, "story waits", "stories wait")} on it directly${waitingOpen.length > openDependentsOf(t.id).length ? `, ${waitingOpen.length} in total through the chain` : ""}.`,
      ],
      consequence: "Every story downstream inherits this delay unless the blocker finishes or the link is removed.",
      suggestedAction: `Make "${t.name}" the team's first priority, or re-plan the stories that depend on it.`,
      tasks: [view(t, false), ...waitingOpen.map((id) => view(taskById.get(id)!, false))],
      memberNames: [nameOf(t.assigneeId)],
      confidence: "measured",
    });
  }

  // Stories blocking several others (not already reported as overdue).
  const keyBlockers = open
    .filter((t) => !isOverdue(t) && openDependentsOf(t.id).length >= BOTTLENECK_RULES.keyBlockerMin)
    .sort((a, b) => openDependentsOf(b.id).length - openDependentsOf(a.id).length);
  for (const t of keyBlockers) {
    const direct = openDependentsOf(t.id);
    const total = Array.from(downstream(depGraph, t.id).keys()).filter((id) => openIds.has(id));
    findings.push({
      kind: "KEY_BLOCKER",
      severity: direct.length >= 3 || (ages.get(t.id)?.days ?? 0) >= BOTTLENECK_RULES.stalledDays ? "HIGH" : "MEDIUM",
      title: `"${t.name}" is blocking ${plural(direct.length, "story", "stories")}`,
      evidence: [
        `${plural(direct.length, "unfinished story waits", "unfinished stories wait")} on "${t.name}" directly${total.length > direct.length ? ` (${total.length} including stories further down the chain)` : ""}.`,
        `It is ${t.status.replace(/_/g, " ").toLowerCase()} and owned by ${nameOf(t.assigneeId)}.`,
      ],
      consequence: "This one story gates several others; a delay here multiplies.",
      suggestedAction: "Give it focus (pairing, review first), or split it so dependents can start sooner.",
      tasks: [view(t), ...direct.map((id) => view(taskById.get(id)!, false))],
      memberNames: [nameOf(t.assigneeId)],
      confidence: confidenceOf([t]),
    });
  }

  // Long chains of unfinished work.
  const chains = longestChains(edges, (id) => openIds.has(id));
  if (chains.longest.length >= BOTTLENECK_RULES.longChainMin) {
    const chainTasks = chains.longest.map((id) => taskById.get(id)!);
    const last = chainTasks[chainTasks.length - 1];
    findings.push({
      kind: "LONG_CHAIN",
      severity: chainTasks.length >= 5 || isOverdue(last) || isDueSoon(last) ? "HIGH" : "MEDIUM",
      title: `A chain of ${chainTasks.length} unfinished stories must happen in order`,
      evidence: [
        `${chainTasks.map((t) => `"${t.name}"`).join(" → ")}.`,
        `The last one, "${last.name}", ${last.dueDate ? `is due ${toDateKey(last.dueDate)}` : "has no due date"}.`,
      ],
      consequence: "Work in a chain cannot run in parallel; any slip early on delays everything after it.",
      suggestedAction: "Check whether any link is really needed, and start the first story in the chain now.",
      tasks: chainTasks.map((t) => view(t, false)),
      memberNames: Array.from(new Set(chainTasks.map((t) => nameOf(t.assigneeId)))),
      confidence: "measured",
    });
  }

  // Unblocked (every blocker finished) but still not started.
  const readyIdle = open.filter(
    (t) =>
      (t.status === TaskStatus.BACKLOG || t.status === TaskStatus.TODO) &&
      (depGraph.blockedBy.get(t.id)?.size ?? 0) > 0 &&
      openBlockersOf(t.id).length === 0,
  );
  if (readyIdle.length) {
    findings.push({
      kind: "READY_NOT_STARTED",
      severity: readyIdle.some((t) => isOverdue(t) || isDueSoon(t)) ? "MEDIUM" : "LOW",
      title: `${plural(readyIdle.length, "story is", "stories are")} unblocked but not started`,
      evidence: [`Every blocker of ${plural(readyIdle.length, "this story", "these stories")} is finished, yet ${readyIdle.length === 1 ? "it is" : "they are"} still in Backlog or To do.`],
      consequence: "The wait for blockers is over; time is now being lost here instead.",
      suggestedAction: "Start them, or tell the owner their blockers are done.",
      tasks: readyIdle.map((t) => view(t, false)),
      memberNames: Array.from(new Set(readyIdle.map((t) => nameOf(t.assigneeId)))),
      confidence: "measured",
    });
  }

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
    edges.length
      ? "Only dependencies recorded as \"blocked by\" links are considered."
      : "No dependencies are recorded here, so knock-on effects between stories are not analysed. Add \"blocked by\" links on stories to include them.",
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
