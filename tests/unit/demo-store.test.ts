import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { quickFill } from "@/features/tasks/lib/quick-fill";
import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import {
  DEMO_EXAMPLE_IDEAS,
  DEMO_MAX_STORIES,
  DEMO_MAX_TITLE,
  DEMO_ME,
  DEMO_MEMBERS,
  DEMO_PROJECTS,
  createDemoStories,
} from "@/features/home/lib/demo-data";
import {
  canAddStory,
  cleanDraft,
  column,
  demoPlan,
  demoReducer,
  demoRisks,
  dependencySummary,
  initialDemoState,
  type DemoDraft,
} from "@/features/home/lib/demo-store";

// Thursday 24 December 2026.
const TODAY = "2026-12-24";

const draft = (over: Partial<DemoDraft> = {}): DemoDraft => ({
  name: "New story",
  projectId: "p-checkout",
  assigneeId: DEMO_ME,
  dueDate: null,
  priority: TaskPriority.NONE,
  weight: null,
  ...over,
});

describe("demo sample data", () => {
  it("is relative to today and has a story in every column", () => {
    const stories = createDemoStories(TODAY);
    expect(stories.find((s) => s.id === "s-coupons")?.dueDate).toBe("2026-12-25");
    const state = initialDemoState(TODAY);
    for (const status of Object.values(TaskStatus)) expect(column(state, status).length).toBeGreaterThan(0);
  });

  it("returns a fresh copy each time (Reset never shares objects)", () => {
    const a = createDemoStories(TODAY);
    const b = createDemoStories(TODAY);
    a[0].blockedBy.push("x");
    expect(b[0].blockedBy).not.toContain("x");
  });
});

describe("demo reducer", () => {
  it("moves a story to another column at the given index and updates its status date", () => {
    let state = initialDemoState(TODAY);
    state = demoReducer(state, { type: "move", id: "s-notes", status: TaskStatus.DONE, index: 0 });
    const done = column(state, TaskStatus.DONE);
    expect(done[0].id).toBe("s-notes");
    expect(done[0].statusSince).toBe(TODAY);
    expect(column(state, TaskStatus.TODO).map((s) => s.id)).not.toContain("s-notes");
    expect(state.stories).toHaveLength(initialDemoState(TODAY).stories.length);
  });

  it("reorders inside a column and clamps an out-of-range index", () => {
    let state = initialDemoState(TODAY);
    const todo = column(state, TaskStatus.TODO).map((s) => s.id);
    state = demoReducer(state, { type: "move", id: todo[0], status: TaskStatus.TODO, index: 99 });
    expect(column(state, TaskStatus.TODO).map((s) => s.id)).toEqual([...todo.slice(1), todo[0]]);
  });

  it("ignores unknown stories and statuses", () => {
    const state = initialDemoState(TODAY);
    expect(demoReducer(state, { type: "move", id: "nope", status: TaskStatus.DONE, index: 0 })).toBe(state);
    expect(demoReducer(state, { type: "move", id: "s-notes", status: "HACKED" as TaskStatus, index: 0 })).toBe(state);
  });

  it("creates a story at the top of To do", () => {
    const state = demoReducer(initialDemoState(TODAY), { type: "create", draft: draft({ name: "  Fix   login  " }) });
    const first = column(state, TaskStatus.TODO)[0];
    expect(first.name).toBe("Fix login");
    expect(first.id).toBe("s-new-1");
  });

  it("keeps markup as plain text and limits the title length", () => {
    const html = `<img src=x onerror="alert(1)"> ${"a".repeat(200)}`;
    const state = demoReducer(initialDemoState(TODAY), { type: "create", draft: draft({ name: html }) });
    const story = column(state, TaskStatus.TODO)[0];
    expect(story.name.startsWith("<img src=x")).toBe(true);
    expect(story.name.length).toBe(DEMO_MAX_TITLE);
  });

  it("drops unknown values from a draft and refuses an empty title", () => {
    expect(cleanDraft(draft({ name: "   " }))).toBeNull();
    const clean = cleanDraft(
      draft({ projectId: "evil", assigneeId: "evil", dueDate: "tomorrow", priority: "MEGA" as TaskPriority, weight: 4 }),
    )!;
    expect(clean).toMatchObject({ projectId: DEMO_PROJECTS[0].id, assigneeId: null, dueDate: null, priority: TaskPriority.NONE, weight: null });
  });

  it(`holds at most ${DEMO_MAX_STORIES} stories`, () => {
    let state = initialDemoState(TODAY);
    for (let i = 0; i < 50; i++) state = demoReducer(state, { type: "create", draft: draft({ name: `Story ${i}` }) });
    expect(state.stories).toHaveLength(DEMO_MAX_STORIES);
    expect(canAddStory(state)).toBe(false);
  });

  it("resets to the sample board", () => {
    let state = initialDemoState(TODAY);
    state = demoReducer(state, { type: "create", draft: draft() });
    state = demoReducer(state, { type: "move", id: "s-sdk", status: TaskStatus.DONE, index: 0 });
    expect(demoReducer(state, { type: "reset" })).toEqual(initialDemoState(TODAY));
  });
});

describe("best next story and dependencies in the demo", () => {
  it("starts with the story due tomorrow and high priority", () => {
    const plan = demoPlan(initialDemoState(TODAY));
    expect(plan.best?.$id).toBe("s-coupons");
    expect(plan.bestReason).toBe("Due tomorrow and high priority");
  });

  it("changes when the best story is done", () => {
    const state = demoReducer(initialDemoState(TODAY), { type: "move", id: "s-coupons", status: TaskStatus.DONE, index: 0 });
    expect(demoPlan(state).best?.$id).toBe("s-notes");
  });

  it("unblocks a story when its blocker is done", () => {
    let state = initialDemoState(TODAY);
    const applePay = () => state.stories.find((s) => s.id === "s-applepay")!;
    const sdk = () => state.stories.find((s) => s.id === "s-sdk")!;
    expect(dependencySummary(state, applePay()).openBlockers).toBe(1);
    expect(dependencySummary(state, sdk()).blocking).toBe(1);
    state = demoReducer(state, { type: "move", id: "s-sdk", status: TaskStatus.DONE, index: 0 });
    state = demoReducer(state, { type: "move", id: "s-coupons", status: TaskStatus.DONE, index: 0 });
    expect(dependencySummary(state, applePay()).openBlockers).toBe(0);
    expect(dependencySummary(state, sdk()).blocking).toBe(0);
    expect(demoPlan(state).best?.$id).toBe("s-applepay");
  });

  it("runs the app's risk checks on the board", () => {
    const titles = demoRisks(initialDemoState(TODAY)).map((r) => r.title);
    expect(titles).toContain("1 story is blocked by unfinished work");
  });
});

describe("demo Auto-fill examples (Quick fill, no AI)", () => {
  const run = (idea: string) =>
    quickFill({
      idea,
      today: TODAY,
      projects: DEMO_PROJECTS.map((p) => ({ ...p })),
      members: DEMO_MEMBERS.map((m) => ({ ...m })),
    });

  it("each example fills something useful", () => {
    expect(run(DEMO_EXAMPLE_IDEAS[0])).toMatchObject({
      title: "Checkout crashes on iPhone",
      priority: TaskPriority.URGENT,
      assigneeId: DEMO_ME,
      dueDate: "2026-12-25",
      projectId: "p-checkout",
    });
    expect(run(DEMO_EXAMPLE_IDEAS[1])).toMatchObject({ estimate: 5, projectId: "p-mobile", dueDate: "2027-01-01" });
    expect(run(DEMO_EXAMPLE_IDEAS[2])).toMatchObject({ assigneeId: "m-meera", estimate: 2, projectId: "p-website" });
  });
});

describe("demo code stays in the browser", () => {
  const root = path.resolve(__dirname, "../../src/features/home");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const full = path.join(dir, f);
      return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(f) ? [full] : [];
    });

  it("never calls the API, AI, storage or renders raw HTML", () => {
    for (const file of files(root)) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(/\bfetch\(|@\/lib\/rpc|\/api\/|features\/ai|use-autofill|localStorage|sessionStorage|dangerouslySetInnerHTML/);
    }
  });
});
