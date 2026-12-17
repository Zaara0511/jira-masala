import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, todayKey, type DateKey } from "@/lib/dates";
import { computeWorkloadScore, DUE_SOON_DAYS, type WorkloadScore } from "@/lib/workload";

import type { DependencyEdge } from "@/features/dependencies/lib/graph";

import { BOTTLENECK_RULES } from "./bottlenecks";
import { daysBetween, indexStatusChanges, isOpen, statusAge, type InsightTask, type StatusChange } from "./flow";

/**
 * Team Knowledge Recovery: a handover brief for one member.
 *
 * Collects, from recorded data only, what someone taking over needs: open
 * work ordered by urgency, what looks stuck, questions on their stories that
 * nobody answered, recent discussion and recently finished work. Nothing is
 * summarised by a model here; the AI assistant may narrate this brief, but
 * the brief itself is factual and every item links to a story.
 */

export interface InsightComment {
  id: string;
  taskId: string;
  authorId: string;
  authorName: string;
  content: string;
  parentCommentId?: string | null;
  createdAt: string;
}

export interface HandoverTask {
  id: string;
  name: string;
  status: TaskStatus;
  dueDate: DateKey | null;
  daysLeft: number | null;
  weight: number | null;
  daysInStatus: number;
  lastActivityAt: string;
  commentCount: number;
  /** Why this story is listed under "needs attention". */
  flags: Array<"overdue" | "due-soon" | "stalled" | "waiting-review" | "unanswered-question" | "blocked">;
}

export interface HandoverQuestion {
  commentId: string;
  taskId: string;
  taskName: string;
  authorName: string;
  excerpt: string;
  askedAt: string;
  daysOpen: number;
}

export interface HandoverDiscussion {
  taskId: string;
  taskName: string;
  authorName: string;
  excerpt: string;
  at: string;
}

export interface HandoverDependency {
  /** The member's story. */
  storyId: string;
  storyName: string;
  /** The story on the other end of the link. */
  otherId: string;
  otherName: string;
  otherOwner: string;
  otherStatus: TaskStatus;
}

export interface HandoverCandidate {
  memberId: string;
  memberName: string;
  workloadScore: number;
  workloadLevel: WorkloadScore["workloadLevel"];
}

export interface HandoverBrief {
  memberId: string;
  memberName: string;
  generatedAt: string;
  today: DateKey;
  workload: WorkloadScore;
  counts: { open: number; overdue: number; dueSoon: number; inReview: number; stalled: number; unansweredQuestions: number; blocked: number; blocking: number };
  /** The member's open stories waiting on unfinished work by anyone. */
  blockedBy: HandoverDependency[];
  /** Other people's unfinished stories waiting on the member's open work. */
  waitingOnThem: HandoverDependency[];
  /** Open stories, most urgent first. */
  openWork: HandoverTask[];
  /** Subset of openWork that needs a decision soon. */
  needsAttention: HandoverTask[];
  unansweredQuestions: HandoverQuestion[];
  recentDiscussion: HandoverDiscussion[];
  recentlyCompleted: Array<{ id: string; name: string; completedAt: string }>;
  /** Other members by current workload, lightest first (workload only). */
  candidateOwners: HandoverCandidate[];
  limitations: string[];
}

export interface HandoverInput {
  memberId: string;
  /** All stories in scope (workspace or project); the brief filters them. */
  tasks: InsightTask[];
  comments: InsightComment[];
  statusChanges: StatusChange[];
  memberNames: Map<string, string>;
  /** Recorded dependency edges in scope. */
  dependencies?: DependencyEdge[];
  /** Stories outside the scope referenced by dependencies. */
  contextTasks?: InsightTask[];
  now?: Date;
  timeZone?: string;
}

export const HANDOVER_RULES = {
  recentDays: 14,
  maxDiscussion: 8,
  excerptLength: 240,
  maxCandidates: 3,
} as const;

/** A comment counts as a question when it contains a question mark outside code or links. */
export function looksLikeQuestion(content: string): boolean {
  const text = content.replace(/`[^`]*`/g, "").replace(/https?:\/\/\S+/g, "");
  return /\?(\s|$)/.test(text);
}

const excerpt = (text: string) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > HANDOVER_RULES.excerptLength ? `${clean.slice(0, HANDOVER_RULES.excerptLength - 1)}…` : clean;
};

const URGENCY: Record<TaskStatus, number> = {
  [TaskStatus.IN_REVIEW]: 0,
  [TaskStatus.IN_PROGRESS]: 1,
  [TaskStatus.TODO]: 2,
  [TaskStatus.BACKLOG]: 3,
  [TaskStatus.DONE]: 4,
};

export function buildHandoverBrief(input: HandoverInput): HandoverBrief {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone ?? "UTC";
  const today = todayKey(timeZone, now);
  const nameOf = (id: string) => input.memberNames.get(id) ?? "Former member";
  const changesByTask = indexStatusChanges(input.statusChanges);

  const mine = input.tasks.filter((t) => t.assigneeId === input.memberId);
  const mineIds = new Set(mine.map((t) => t.id));
  const open = mine.filter(isOpen);

  const commentsByTask = new Map<string, InsightComment[]>();
  for (const c of input.comments) {
    if (!mineIds.has(c.taskId)) continue;
    const list = commentsByTask.get(c.taskId) ?? [];
    list.push(c);
    commentsByTask.set(c.taskId, list);
  }
  for (const list of Array.from(commentsByTask.values())) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // A question is answered when someone replied in its thread, or when the
  // next top-level comment by someone else is not itself a new question.
  // This is a heuristic and is labelled as such in `limitations`.
  const unanswered: HandoverQuestion[] = [];
  const taskById = new Map(mine.map((t) => [t.id, t]));
  for (const [taskId, list] of Array.from(commentsByTask.entries())) {
    const task = taskById.get(taskId);
    if (!task || !isOpen(task)) continue;
    for (const c of list) {
      if (c.parentCommentId || !looksLikeQuestion(c.content)) continue;
      const replied = list.some((r) => r.parentCommentId === c.id);
      const nextByOther = list.find((r) => !r.parentCommentId && r.createdAt > c.createdAt && r.authorId !== c.authorId);
      const answeredInline = !!nextByOther && !looksLikeQuestion(nextByOther.content);
      if (replied || answeredInline) continue;
      unanswered.push({
        commentId: c.id,
        taskId,
        taskName: task.name,
        authorName: c.authorName,
        excerpt: excerpt(c.content),
        askedAt: c.createdAt,
        daysOpen: daysBetween(c.createdAt, now),
      });
    }
  }
  unanswered.sort((a, b) => a.askedAt.localeCompare(b.askedAt));
  const questionTasks = new Set(unanswered.map((q) => q.taskId));

  const allById = new Map([...(input.contextTasks ?? []), ...input.tasks].map((t) => [t.id, t]));
  const edges = (input.dependencies ?? []).filter((e) => allById.has(e.blockerId) && allById.has(e.blockedId));
  const isOpenId = (id: string) => isOpen(allById.get(id)!);
  const link = (storyId: string, otherId: string): HandoverDependency => {
    const other = allById.get(otherId)!;
    return { storyId, storyName: allById.get(storyId)!.name, otherId, otherName: other.name, otherOwner: nameOf(other.assigneeId), otherStatus: other.status };
  };
  const blockedBy = edges.filter((e) => mineIds.has(e.blockedId) && isOpenId(e.blockedId) && isOpenId(e.blockerId)).map((e) => link(e.blockedId, e.blockerId));
  const waitingOnThem = edges
    .filter((e) => mineIds.has(e.blockerId) && isOpenId(e.blockerId) && isOpenId(e.blockedId) && !mineIds.has(e.blockedId))
    .map((e) => link(e.blockerId, e.blockedId));
  const blockedStoryIds = new Set(blockedBy.map((d) => d.storyId));

  const openWork: HandoverTask[] = open
    .map((t) => {
      const key = toDateKey(t.dueDate ?? undefined);
      const daysLeft = key ? diffDateKeys(key, today) : null;
      const age = statusAge(t, changesByTask, now);
      const comments = commentsByTask.get(t.id) ?? [];
      const lastComment = comments.length ? comments[comments.length - 1].createdAt : null;
      const lastActivityAt = [t.updatedAt, lastComment].filter(Boolean).sort().pop() as string;
      const flags: HandoverTask["flags"] = [];
      if (daysLeft !== null && daysLeft < 0) flags.push("overdue");
      else if (daysLeft !== null && daysLeft <= DUE_SOON_DAYS) flags.push("due-soon");
      if (t.status === TaskStatus.IN_PROGRESS && age.days >= BOTTLENECK_RULES.stalledDays) flags.push("stalled");
      if (t.status === TaskStatus.IN_REVIEW) flags.push("waiting-review");
      if (questionTasks.has(t.id)) flags.push("unanswered-question");
      if (blockedStoryIds.has(t.id)) flags.push("blocked");
      return {
        id: t.id,
        name: t.name,
        status: t.status,
        dueDate: key,
        daysLeft,
        weight: t.weight ?? null,
        daysInStatus: age.days,
        lastActivityAt,
        commentCount: comments.length,
        flags,
      };
    })
    .sort((a, b) => {
      const overdueA = a.flags.includes("overdue") ? 0 : 1;
      const overdueB = b.flags.includes("overdue") ? 0 : 1;
      if (overdueA !== overdueB) return overdueA - overdueB;
      const dueA = a.daysLeft ?? Number.POSITIVE_INFINITY;
      const dueB = b.daysLeft ?? Number.POSITIVE_INFINITY;
      if (dueA !== dueB) return dueA - dueB;
      return URGENCY[a.status] - URGENCY[b.status];
    });

  const needsAttention = openWork.filter((t) => t.flags.length > 0);

  const recentCutoff = new Date(now.getTime() - HANDOVER_RULES.recentDays * 86_400_000).toISOString();
  const recentDiscussion: HandoverDiscussion[] = Array.from(commentsByTask.entries())
    .flatMap(([taskId, list]) => list.map((c) => ({ c, task: taskById.get(taskId)! })))
    .filter(({ c }) => c.createdAt >= recentCutoff)
    .sort((a, b) => b.c.createdAt.localeCompare(a.c.createdAt))
    .slice(0, HANDOVER_RULES.maxDiscussion)
    .map(({ c, task }) => ({ taskId: task.id, taskName: task.name, authorName: c.authorName, excerpt: excerpt(c.content), at: c.createdAt }));

  const recentlyCompleted = mine
    .filter((t) => t.status === TaskStatus.DONE)
    .map((t) => ({ id: t.id, name: t.name, completedAt: statusAge(t, changesByTask, now).since }))
    .filter((t) => t.completedAt >= recentCutoff)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));

  const workloadOf = (memberId: string) =>
    computeWorkloadScore(
      input.tasks
        .filter((t) => t.assigneeId === memberId)
        .map((t) => ({ status: t.status, dueDate: t.dueDate ?? undefined, weight: t.weight ?? undefined })),
      now,
      timeZone,
    );

  const candidateOwners = Array.from(input.memberNames.keys())
    .filter((id) => id !== input.memberId)
    .map((id) => {
      const w = workloadOf(id);
      return { memberId: id, memberName: nameOf(id), workloadScore: w.workloadScore, workloadLevel: w.workloadLevel };
    })
    .sort((a, b) => a.workloadScore - b.workloadScore)
    .slice(0, HANDOVER_RULES.maxCandidates);

  return {
    memberId: input.memberId,
    memberName: nameOf(input.memberId),
    generatedAt: now.toISOString(),
    today,
    workload: workloadOf(input.memberId),
    counts: {
      open: openWork.length,
      overdue: openWork.filter((t) => t.flags.includes("overdue")).length,
      dueSoon: openWork.filter((t) => t.flags.includes("due-soon")).length,
      inReview: openWork.filter((t) => t.status === TaskStatus.IN_REVIEW).length,
      stalled: openWork.filter((t) => t.flags.includes("stalled")).length,
      unansweredQuestions: unanswered.length,
      blocked: blockedStoryIds.size,
      blocking: new Set(waitingOnThem.map((d) => d.storyId)).size,
    },
    blockedBy,
    waitingOnThem,
    openWork,
    needsAttention,
    unansweredQuestions: unanswered,
    recentDiscussion,
    recentlyCompleted,
    candidateOwners,
    limitations: [
      "Questions are detected by a question mark in a comment that got no reply; a question answered elsewhere (chat, a call) still shows as open.",
      "Suggested owners are ranked by current workload only, not by skills; choose with the team.",
      "Decisions are not recorded as such in the app, so the brief cannot list them.",
      "Dependencies come from recorded \"blocked by\" links only.",
    ],
  };
}
