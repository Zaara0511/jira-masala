import { describe, expect, it } from "vitest";

import { completeSprintSchema, createSprintSchema, sprintStoriesSchema, updateSprintSchema } from "@/features/sprints/schemas";
import {
  SprintStatus,
  nextSprintName,
  sortSprints,
  sprintDatesError,
  sprintProgress,
  unfinishedStoryIds,
} from "@/features/sprints/lib/sprints";
import { missingSchemaFor, parseFeatures } from "../emulator/feature-schema";

const s = (status: string, weight?: number, $id = Math.random().toString(36).slice(2)) => ({ $id, status, weight });

describe("sprintProgress", () => {
  it("counts stories and points, done and total", () => {
    expect(sprintProgress([s("DONE", 3), s("TODO", 5), s("IN_PROGRESS"), s("DONE")])).toEqual({
      stories: 4, doneStories: 2, points: 8, donePoints: 3, percent: 38,
    });
  });
  it("uses stories for the percentage when nothing is estimated", () => {
    expect(sprintProgress([s("DONE"), s("TODO"), s("TODO"), s("TODO")]).percent).toBe(25);
  });
  it("is 0% for an empty sprint, and ignores bad estimates", () => {
    expect(sprintProgress([])).toEqual({ stories: 0, doneStories: 0, points: 0, donePoints: 0, percent: 0 });
    expect(sprintProgress([{ $id: "x", status: "DONE", weight: Number.NaN }]).points).toBe(0);
  });
});

describe("unfinishedStoryIds", () => {
  it("returns every story that is not Done", () => {
    expect(unfinishedStoryIds([s("DONE", 1, "a"), s("TODO", 1, "b"), s("IN_REVIEW", 1, "c"), s("BACKLOG", 1, "d")])).toEqual(["b", "c", "d"]);
  });
});

describe("sprintDatesError", () => {
  it("accepts no dates, one date, or an end on or after the start", () => {
    expect(sprintDatesError(undefined, undefined)).toBeNull();
    expect(sprintDatesError("2027-01-04", undefined)).toBeNull();
    expect(sprintDatesError("2027-01-04", "2027-01-04")).toBeNull();
    expect(sprintDatesError("2027-01-04", "2027-01-18")).toBeNull();
  });
  it("refuses an end before the start", () => {
    expect(sprintDatesError("2027-01-18", "2027-01-04")).toMatch(/end/i);
  });
});

describe("nextSprintName", () => {
  it("numbers sprints after the highest existing number", () => {
    expect(nextSprintName([])).toBe("Sprint 1");
    expect(nextSprintName(["Sprint 1", "Sprint 3", "Launch"])).toBe("Sprint 4");
  });
});

describe("sortSprints", () => {
  it("shows the active sprint first, then planned (oldest first), then completed (newest first)", () => {
    const list = [
      { $id: "c1", status: SprintStatus.COMPLETED, $createdAt: "2026-01-01", completedAt: "2026-02-01" },
      { $id: "p2", status: SprintStatus.PLANNED, $createdAt: "2026-03-02" },
      { $id: "a", status: SprintStatus.ACTIVE, $createdAt: "2026-02-15" },
      { $id: "c2", status: SprintStatus.COMPLETED, $createdAt: "2026-01-15", completedAt: "2026-02-15" },
      { $id: "p1", status: SprintStatus.PLANNED, $createdAt: "2026-03-01" },
    ];
    expect(sortSprints(list).map((x) => x.$id)).toEqual(["a", "p1", "p2", "c2", "c1"]);
  });
});

describe("sprint request schemas", () => {
  it("trims names, limits them to 64 characters and refuses empty ones", () => {
    expect(createSprintSchema.parse({ projectId: "p", name: "  Sprint 1 " }).name).toBe("Sprint 1");
    expect(createSprintSchema.safeParse({ projectId: "p", name: "   " }).success).toBe(false);
    expect(createSprintSchema.safeParse({ projectId: "p", name: "x".repeat(65) }).success).toBe(false);
  });
  it("refuses an end date before the start date", () => {
    expect(createSprintSchema.safeParse({ projectId: "p", name: "S", startDate: "2027-01-18", endDate: "2027-01-04" }).success).toBe(false);
    expect(updateSprintSchema.safeParse({ startDate: "2027-01-18", endDate: "2027-01-04" }).success).toBe(false);
  });
  it("needs a target sprint only when moving unfinished stories to a sprint", () => {
    expect(completeSprintSchema.safeParse({ moveTo: "backlog" }).success).toBe(true);
    expect(completeSprintSchema.safeParse({ moveTo: "sprint" }).success).toBe(false);
    expect(completeSprintSchema.safeParse({ moveTo: "sprint", targetSprintId: "s2" }).success).toBe(true);
    expect(completeSprintSchema.safeParse({ moveTo: "elsewhere" }).success).toBe(false);
  });
  it("adds 1 to 100 distinct stories at a time", () => {
    expect(sprintStoriesSchema.safeParse({ taskIds: [] }).success).toBe(false);
    expect(sprintStoriesSchema.safeParse({ taskIds: Array.from({ length: 101 }, (_, i) => `t${i}`) }).success).toBe(false);
    expect(sprintStoriesSchema.parse({ taskIds: ["a", "a", "b"] }).taskIds).toEqual(["a", "b"]);
  });
});

describe("feature schema for the emulator", () => {
  it("treats sprint fields as missing unless sprints are on", () => {
    expect(missingSchemaFor(["epics"])).toEqual({ collections: ["sprints"], attributes: { tasks: ["sprintId"] } });
    expect(missingSchemaFor(["sprints", "epics"])).toBeNull();
    expect(parseFeatures("none")).toEqual([]);
    expect(parseFeatures(undefined)).toContain("sprints");
  });
});
