import { describe, expect, it } from "vitest";

import { formatActivityText, statusLabel } from "@/lib/activity-text";

describe("activity and notification wording (QA-14, QA-15)", () => {
  it("says story, including old entries", () => {
    expect(formatActivityText("Task created")).toBe("Story created");
    expect(formatActivityText("Task updated")).toBe("Story updated");
    expect(formatActivityText("Task deleted")).toBe("Story deleted");
    expect(formatActivityText("Reordered 1 task(s)")).toBe("Reordered 1 story");
    expect(formatActivityText("Reordered 4 task(s)")).toBe("Reordered 4 stories");
    expect(formatActivityText("Task assigned to you")).toBe("Story assigned to you");
    expect(formatActivityText("Task status changed")).toBe("Story status changed");
    expect(formatActivityText("New comment on your task")).toBe("New comment on your story");
  });

  it("shows readable statuses, including old entries", () => {
    expect(formatActivityText("Status changed from IN_PROGRESS to IN_REVIEW")).toBe("Status changed from In Progress to In Review");
    expect(formatActivityText("Status changed from TODO to DONE, Assignee changed")).toBe("Status changed from Todo to Done, Assignee changed");
    expect(formatActivityText('Alice changed status of "Fix login" to IN_PROGRESS.')).toBe('Alice changed status of "Fix login" to In Progress.');
    expect(statusLabel("BACKLOG")).toBe("Backlog");
  });

  it("never rewrites story names or other text", () => {
    expect(formatActivityText('Alice commented on "Task force IN_PROGRESS"')).toBe('Alice commented on "Task force IN_PROGRESS"');
    expect(formatActivityText("Task created by the import")).toBe("Task created by the import");
    expect(formatActivityText("Workspace created")).toBe("Workspace created");
    expect(formatActivityText("")).toBe("");
    expect(formatActivityText(undefined)).toBe("");
  });
});
