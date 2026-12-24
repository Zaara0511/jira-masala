import { describe, expect, it } from "vitest";

import { EPIC_COLORS, epicColorClass, isEpicColor, sortEpics } from "@/features/epics/lib/epics";
import { createEpicSchema, epicStoriesSchema, updateEpicSchema } from "@/features/epics/schemas";
import { storyProgress } from "@/lib/story-progress";
import { sprintProgress } from "@/features/sprints/lib/sprints";
import { missingSchemaFor, parseFeatures } from "../emulator/feature-schema";

describe("epic colours", () => {
  it("offers a fixed palette and maps each colour to a full class name", () => {
    expect(EPIC_COLORS.length).toBeGreaterThanOrEqual(6);
    for (const c of EPIC_COLORS) {
      expect(isEpicColor(c)).toBe(true);
      expect(epicColorClass(c)).toMatch(/^bg-[a-z]+-\d{3}$/);
    }
  });
  it("refuses anything outside the palette (no CSS or HTML can be stored)", () => {
    for (const bad of ["#ff0000", "red; background:url(x)", "<b>", "", "RED"]) expect(isEpicColor(bad)).toBe(false);
    expect(epicColorClass("nope")).toBe(epicColorClass(EPIC_COLORS[0]));
  });
});

describe("epic request schemas", () => {
  it("trims names (1–64 characters) and needs a palette colour", () => {
    expect(createEpicSchema.parse({ projectId: "p", name: " Checkout ", color: "blue" }).name).toBe("Checkout");
    expect(createEpicSchema.safeParse({ projectId: "p", name: "", color: "blue" }).success).toBe(false);
    expect(createEpicSchema.safeParse({ projectId: "p", name: "x".repeat(65), color: "blue" }).success).toBe(false);
    expect(createEpicSchema.safeParse({ projectId: "p", name: "A", color: "#000" }).success).toBe(false);
    expect(updateEpicSchema.safeParse({ color: "green" }).success).toBe(true);
    expect(updateEpicSchema.safeParse({ color: "url(x)" }).success).toBe(false);
  });
  it("adds 1 to 100 distinct stories at a time", () => {
    expect(epicStoriesSchema.safeParse({ taskIds: [] }).success).toBe(false);
    expect(epicStoriesSchema.parse({ taskIds: ["a", "a"] }).taskIds).toEqual(["a"]);
  });
});

describe("sortEpics", () => {
  it("lists epics by name, case-insensitively", () => {
    expect(sortEpics([{ name: "beta" }, { name: "Alpha" }, { name: "gamma" }]).map((e) => e.name)).toEqual(["Alpha", "beta", "gamma"]);
  });
});

describe("storyProgress", () => {
  it("is shared by sprints and epics", () => {
    const stories = [{ $id: "a", status: "DONE", weight: 2 }, { $id: "b", status: "TODO", weight: 2 }];
    expect(storyProgress(stories)).toEqual({ stories: 2, doneStories: 1, points: 4, donePoints: 2, percent: 50 });
    expect(sprintProgress(stories)).toEqual(storyProgress(stories));
  });
});

describe("feature schema for the emulator", () => {
  it("treats epic fields as missing unless epics are on", () => {
    expect(missingSchemaFor(["sprints"])).toEqual({ collections: ["epics"], attributes: { tasks: ["epicId"] } });
    expect(missingSchemaFor(["sprints", "epics"])).toBeNull();
    expect(parseFeatures(undefined)).toEqual(expect.arrayContaining(["sprints", "epics"]));
  });
});
