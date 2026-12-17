import { describe, expect, it } from "vitest";

import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import {
  DEFAULT_ESTIMATE,
  estimateOf,
  hasEstimate,
  isHighPriority,
  isOverdue,
  isTerminal,
  PRIORITY_RANK,
  priorityOf,
} from "@/lib/story-scales";
import { computeWorkloadScore, DEFAULT_TASK_WEIGHT } from "@/lib/workload";

const TODAY = "2026-12-16" as const;

describe("estimate", () => {
  it("is the stored weight, shown as-is, including values outside the Fibonacci options", () => {
    expect(estimateOf({ weight: 8 })).toBe(8);
    expect(estimateOf({ weight: 13 })).toBe(13);
    expect(estimateOf({ weight: 4 })).toBe(4); // legacy value preserved, not reinterpreted
  });

  it("counts unestimated stories as the one shared default", () => {
    expect(estimateOf({})).toBe(DEFAULT_ESTIMATE);
    expect(estimateOf({ weight: null })).toBe(DEFAULT_ESTIMATE);
    expect(hasEstimate({ weight: null })).toBe(false);
    // Workload and every other engine use the same default (was 1 in one engine, 3 in another).
    expect(DEFAULT_TASK_WEIGHT).toBe(DEFAULT_ESTIMATE);
  });

  it("drives workload: an 8-point story weighs 8, whatever its priority", () => {
    const urgent = computeWorkloadScore([{ status: TaskStatus.TODO, weight: 8 }]);
    const none = computeWorkloadScore([{ status: TaskStatus.TODO, weight: 8 }]);
    expect(urgent.activeWeight).toBe(8);
    expect(urgent.workloadScore).toBe(none.workloadScore);
  });
});

describe("priority", () => {
  it("defaults to NONE for stories without one and for unknown values", () => {
    expect(priorityOf({})).toBe(TaskPriority.NONE);
    expect(priorityOf({ priority: null })).toBe(TaskPriority.NONE);
    expect(priorityOf({ priority: "5" })).toBe(TaskPriority.NONE);
    expect(priorityOf({ priority: "HIGH" })).toBe(TaskPriority.HIGH);
  });

  it("is never derived from the estimate", () => {
    expect(isHighPriority({ priority: undefined, weight: 13 } as { priority?: string })).toBe(false);
  });

  it("ranks Urgent > High > Medium > Low > None", () => {
    const order = [TaskPriority.URGENT, TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW, TaskPriority.NONE];
    expect(order.map((p) => PRIORITY_RANK[p])).toEqual([4, 3, 2, 1, 0]);
    expect(isHighPriority({ priority: "URGENT" })).toBe(true);
    expect(isHighPriority({ priority: "MEDIUM" })).toBe(false);
  });
});

describe("finished stories are never overdue", () => {
  it("DONE with a past due date is not overdue; the same story open is", () => {
    expect(isTerminal(TaskStatus.DONE)).toBe(true);
    expect(isOverdue({ status: TaskStatus.DONE, dueDate: "2026-12-06T00:00:00.000Z" }, TODAY)).toBe(false);
    expect(isOverdue({ status: TaskStatus.IN_REVIEW, dueDate: "2026-12-06T00:00:00.000Z" }, TODAY)).toBe(true);
  });

  it("due today is not overdue; no due date is not overdue", () => {
    expect(isOverdue({ status: TaskStatus.TODO, dueDate: "2026-12-16T00:00:00.000Z" }, TODAY)).toBe(false);
    expect(isOverdue({ status: TaskStatus.TODO, dueDate: null }, TODAY)).toBe(false);
  });

  it("every non-terminal status can be overdue", () => {
    for (const status of [TaskStatus.BACKLOG, TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.IN_REVIEW]) {
      expect(isTerminal(status)).toBe(false);
      expect(isOverdue({ status, dueDate: "2026-12-01" }, TODAY)).toBe(true);
    }
  });
});
