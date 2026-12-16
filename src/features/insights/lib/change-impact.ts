import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, todayKey, type DateKey } from "@/lib/dates";
import { computeWorkloadScore, DUE_SOON_DAYS, type WorkloadScore } from "@/lib/workload";

import type { InsightTask } from "./flow";

/**
 * Change Impact Explainer.
 *
 * Before a reassignment, due-date, weight or status change is saved, show
 * what it does to the people involved and to the story's deadline. Workload
 * numbers come from the canonical formula (src/lib/workload.ts) applied to
 * the current data, so they are exact for "if nothing else changes". Deadline
 * effects are labelled as estimates. Dependencies are not stored, so effects
 * on other stories are never claimed.
 */

export interface ProposedChange {
  assigneeId?: string;
  dueDate?: string | null;
  weight?: number | null;
  status?: TaskStatus;
}

export interface WorkloadEffect {
  memberId: string;
  memberName: string;
  role: "current assignee" | "new assignee";
  before: WorkloadScore;
  after: WorkloadScore;
  levelChanged: boolean;
}

export interface DeadlineEffect {
  before: { dueDate: DateKey | null; daysLeft: number | null; state: DeadlineState };
  after: { dueDate: DateKey | null; daysLeft: number | null; state: DeadlineState };
}

export type DeadlineState = "none" | "overdue" | "due-today" | "due-soon" | "on-track" | "done";

export type ImpactLevel = "none" | "info" | "caution" | "warning";

export interface ImpactNote {
  level: Exclude<ImpactLevel, "none">;
  /** `calculated` = follows from current data; `estimate` = a likely outcome. */
  certainty: "calculated" | "estimate";
  message: string;
}

export interface ChangeImpact {
  taskName: string;
  changedFields: Array<keyof ProposedChange>;
  workload: WorkloadEffect[];
  deadline: DeadlineEffect | null;
  notes: ImpactNote[];
  /** Highest note level, for a single badge in the UI. */
  level: ImpactLevel;
  limitations: string[];
}

export interface ChangeImpactInput {
  task: InsightTask;
  change: ProposedChange;
  /** Open (and done) stories in the workspace, used for workload. */
  workspaceTasks: InsightTask[];
  memberNames: Map<string, string>;
  now?: Date;
  timeZone?: string;
}

const LEVEL_RANK: Record<ImpactLevel, number> = { none: 0, info: 1, caution: 2, warning: 3 };

export function explainChangeImpact(input: ChangeImpactInput): ChangeImpact {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone ?? "UTC";
  const today = todayKey(timeZone, now);
  const { task, change } = input;
  const nameOf = (id: string) => input.memberNames.get(id) ?? "Former member";

  const after: InsightTask = {
    ...task,
    ...(change.assigneeId !== undefined ? { assigneeId: change.assigneeId } : {}),
    ...(change.dueDate !== undefined ? { dueDate: change.dueDate } : {}),
    ...(change.weight !== undefined ? { weight: change.weight } : {}),
    ...(change.status !== undefined ? { status: change.status } : {}),
  };

  const changedFields = (Object.keys(change) as Array<keyof ProposedChange>).filter((key) => {
    if (change[key] === undefined) return false;
    if (key === "dueDate") return toDateKey(change.dueDate ?? undefined) !== toDateKey(task.dueDate ?? undefined);
    return change[key] !== task[key];
  });

  const notes: ImpactNote[] = [];
  const workload: WorkloadEffect[] = [];

  const scoreFor = (memberId: string, replace: InsightTask | null) => {
    const tasks = input.workspaceTasks
      .filter((t) => t.id !== task.id && t.assigneeId === memberId)
      .concat(replace && replace.assigneeId === memberId ? [replace] : []);
    return computeWorkloadScore(
      tasks.map((t) => ({ status: t.status, dueDate: t.dueDate ?? undefined, weight: t.weight ?? undefined })),
      now,
      timeZone,
    );
  };

  if (changedFields.length > 0) {
    const people = Array.from(new Set([task.assigneeId, after.assigneeId])).filter(Boolean);
    const reassigned = after.assigneeId !== task.assigneeId;
    for (const memberId of people) {
      const before = scoreFor(memberId, task);
      const afterScore = scoreFor(memberId, after);
      workload.push({
        memberId,
        memberName: nameOf(memberId),
        role: reassigned && memberId === after.assigneeId ? "new assignee" : "current assignee",
        before,
        after: afterScore,
        levelChanged: before.workloadLevel !== afterScore.workloadLevel,
      });
    }
  }

  for (const effect of workload) {
    const delta = Math.round((effect.after.workloadScore - effect.before.workloadScore) * 10) / 10;
    if (delta === 0) continue;
    const direction = delta > 0 ? "rises" : "falls";
    const levelText = effect.levelChanged
      ? `, moving from ${effect.before.workloadLevel} to ${effect.after.workloadLevel}`
      : "";
    notes.push({
      level: effect.after.workloadLevel === "High" && delta > 0 ? "warning" : effect.levelChanged && delta > 0 ? "caution" : "info",
      certainty: "calculated",
      message: `${effect.memberName}'s workload ${direction} from ${effect.before.workloadScore} to ${effect.after.workloadScore}${levelText}.`,
    });
  }

  if (change.assigneeId !== undefined && change.assigneeId !== task.assigneeId && !input.memberNames.has(change.assigneeId)) {
    notes.push({ level: "warning", certainty: "calculated", message: "The new assignee is not a member of this workspace." });
  }

  let deadline: DeadlineEffect | null = null;
  if (changedFields.includes("dueDate") || changedFields.includes("status")) {
    const describe = (t: InsightTask) => {
      const key = toDateKey(t.dueDate ?? undefined);
      const daysLeft = key ? diffDateKeys(key, today) : null;
      return { dueDate: key, daysLeft, state: deadlineState(t.status, daysLeft) };
    };
    deadline = { before: describe(task), after: describe(after) };
    const b = deadline.before;
    const a = deadline.after;

    if (a.state === "overdue" && b.state !== "overdue") {
      notes.push({ level: "warning", certainty: "calculated", message: "The new due date is in the past, so the story will show as overdue immediately." });
    } else if (b.state === "overdue" && a.state !== "overdue" && a.state !== "done") {
      notes.push({ level: "info", certainty: "calculated", message: "The story will no longer count as overdue." });
    }
    if ((a.state === "due-today" || a.state === "due-soon") && b.state === "on-track") {
      notes.push({
        level: "caution",
        certainty: "estimate",
        message: `The story moves into the ${DUE_SOON_DAYS}-day deadline window${after.status === TaskStatus.BACKLOG || after.status === TaskStatus.TODO ? " and has not started, so it is at risk of missing the date" : ""}.`,
      });
    }
    if (b.daysLeft !== null && a.daysLeft !== null && a.daysLeft > b.daysLeft && b.state !== "done") {
      notes.push({ level: "info", certainty: "calculated", message: `The deadline moves ${a.daysLeft - b.daysLeft} day${a.daysLeft - b.daysLeft === 1 ? "" : "s"} later.` });
    }
    if (b.daysLeft !== null && a.daysLeft !== null && a.daysLeft < b.daysLeft && a.state !== "overdue") {
      notes.push({ level: "caution", certainty: "estimate", message: `The deadline moves ${b.daysLeft - a.daysLeft} day${b.daysLeft - a.daysLeft === 1 ? "" : "s"} earlier; check the assignee can absorb it.` });
    }
  }

  if (changedFields.includes("status") && after.status === TaskStatus.DONE) {
    notes.push({ level: "info", certainty: "calculated", message: "Marking the story done removes it from workload and overdue counts." });
  }

  const level = notes.reduce<ImpactLevel>((max, n) => (LEVEL_RANK[n.level] > LEVEL_RANK[max] ? n.level : max), "none");

  return {
    taskName: task.name,
    changedFields,
    workload,
    deadline,
    notes,
    level,
    limitations: [
      "Dependencies between stories are not recorded, so effects on other stories cannot be calculated.",
      "Workload figures assume nothing else changes; they use the same formula as the rest of the app.",
    ],
  };
}

function deadlineState(status: TaskStatus, daysLeft: number | null): DeadlineState {
  if (status === TaskStatus.DONE) return "done";
  if (daysLeft === null) return "none";
  if (daysLeft < 0) return "overdue";
  if (daysLeft === 0) return "due-today";
  if (daysLeft <= DUE_SOON_DAYS) return "due-soon";
  return "on-track";
}
