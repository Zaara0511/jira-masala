import { describe, expect, it } from "vitest";

import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import {
  compareStories,
  firstName,
  greetingFor,
  planToday,
  reasonFor,
  weekOf,
  type PlanStory,
} from "@/lib/today-plan";

// Tuesday 22 December 2026; that week runs Monday 21 – Sunday 27.
const TODAY = "2026-12-22";
const due = (key: string) => `${key}T00:00:00.000Z`;

let n = 0;
const story = (over: Partial<PlanStory> = {}): PlanStory => ({
  $id: `s${String(++n).padStart(3, "0")}`,
  name: "Story",
  status: TaskStatus.TODO,
  dueDate: due("2027-01-15"),
  priority: TaskPriority.NONE,
  weight: 3,
  dependencies: { openBlockers: 0 },
  ...over,
});
const best = (...stories: PlanStory[]) => planToday(stories, TODAY).best?.$id;

describe("greetingFor", () => {
  it.each([
    [4, 59, "Good evening"],
    [5, 0, "Good morning"],
    [11, 59, "Good morning"],
    [12, 0, "Good afternoon"],
    [16, 59, "Good afternoon"],
    [17, 0, "Good evening"],
    [0, 0, "Good evening"],
    [23, 59, "Good evening"],
  ])("%i:%i → %s", (hour, _minute, expected) => {
    expect(greetingFor(hour)).toBe(expected);
  });
});

describe("firstName", () => {
  it("takes the first word and ignores empty names", () => {
    expect(firstName("Zaara Test")).toBe("Zaara");
    expect(firstName("  Priya  ")).toBe("Priya");
    expect(firstName("")).toBeNull();
    expect(firstName("   ")).toBeNull();
    expect(firstName(undefined)).toBeNull();
  });
});

describe("best next task ranking", () => {
  it("puts overdue first, even over urgent work due tomorrow", () => {
    const overdue = story({ dueDate: due("2026-12-20"), priority: TaskPriority.LOW });
    const urgent = story({ dueDate: due("2026-12-23"), priority: TaskPriority.URGENT, status: TaskStatus.IN_PROGRESS });
    expect(best(urgent, overdue)).toBe(overdue.$id);
  });

  it("then due today or tomorrow, over work already in progress", () => {
    const tomorrow = story({ dueDate: due("2026-12-23") });
    const started = story({ dueDate: due("2026-12-30"), status: TaskStatus.IN_PROGRESS, priority: TaskPriority.URGENT });
    expect(best(started, tomorrow)).toBe(tomorrow.$id);
  });

  it("treats today and tomorrow as one tier, then ranks by priority", () => {
    const today = story({ dueDate: due("2026-12-22"), priority: TaskPriority.LOW });
    const tomorrowHigh = story({ dueDate: due("2026-12-23"), priority: TaskPriority.HIGH });
    expect(best(today, tomorrowHigh)).toBe(tomorrowHigh.$id);
  });

  it("then in progress, over higher priority", () => {
    const started = story({ status: TaskStatus.IN_PROGRESS, priority: TaskPriority.LOW });
    const high = story({ priority: TaskPriority.HIGH });
    expect(best(high, started)).toBe(started.$id);
  });

  it("then highest priority, then earliest due date, then smallest estimate", () => {
    const medium = story({ priority: TaskPriority.MEDIUM, dueDate: due("2027-01-02") });
    const high = story({ priority: TaskPriority.HIGH, dueDate: due("2027-02-01") });
    expect(best(medium, high)).toBe(high.$id);

    const later = story({ dueDate: due("2027-01-20") });
    const earlier = story({ dueDate: due("2027-01-05") });
    expect(best(later, earlier)).toBe(earlier.$id);

    const big = story({ weight: 8 });
    const small = story({ weight: 1 });
    expect(best(big, small)).toBe(small.$id);
  });

  it("sorts missing due dates and estimates last, and breaks ties by id", () => {
    const noDate = story({ dueDate: null });
    const dated = story();
    expect(best(noDate, dated)).toBe(dated.$id);

    const noEstimate = story({ weight: null });
    const estimated = story({ weight: 13 });
    expect(best(noEstimate, estimated)).toBe(estimated.$id);

    const a = story({ $id: "a" });
    const b = story({ $id: "b" });
    expect(compareStories(a, b, TODAY)).toBeLessThan(0);
    expect(best(b, a)).toBe("a");
  });

  it("only considers unfinished, unblocked stories", () => {
    const done = story({ status: TaskStatus.DONE, dueDate: due("2026-12-01") });
    const blocked = story({ dueDate: due("2026-12-01"), dependencies: { openBlockers: 1 } });
    const ok = story();
    const plan = planToday([done, blocked, ok], TODAY);
    expect(plan.best?.$id).toBe(ok.$id);
    expect(plan.blocked.map((s) => s.$id)).toEqual([blocked.$id]);
  });

  it("reports when everything pending is blocked", () => {
    const blocked = story({ dependencies: { openBlockers: 2 } });
    const plan = planToday([blocked, story({ status: TaskStatus.DONE })], TODAY);
    expect(plan.best).toBeNull();
    expect(plan.blocked).toHaveLength(1);
  });

  it("lists up to three more, in rank order, never repeating the best", () => {
    const stories = [
      story({ dueDate: due("2027-01-04") }),
      story({ dueDate: due("2026-12-21") }),
      story({ dueDate: due("2027-01-03") }),
      story({ dueDate: due("2027-01-02") }),
      story({ dueDate: due("2027-01-01") }),
    ];
    const plan = planToday(stories, TODAY);
    expect(plan.best?.$id).toBe(stories[1].$id);
    expect(plan.alsoPending.map((s) => s.$id)).toEqual([stories[4].$id, stories[3].$id, stories[2].$id]);
  });

  it("returns nothing when nothing is pending", () => {
    const plan = planToday([story({ status: TaskStatus.DONE })], TODAY);
    expect(plan.best).toBeNull();
    expect(plan.alsoPending).toEqual([]);
    expect(plan.blocked).toEqual([]);
  });
});

describe("reasonFor", () => {
  it("gives one short reason", () => {
    expect(reasonFor(story({ dueDate: due("2026-12-23"), priority: TaskPriority.HIGH }), TODAY)).toBe("Due tomorrow and high priority");
    expect(reasonFor(story({ dueDate: due("2026-12-22") }), TODAY)).toBe("Due today");
    expect(reasonFor(story({ dueDate: due("2026-12-21") }), TODAY)).toBe("Overdue by 1 day");
    expect(reasonFor(story({ dueDate: due("2026-12-19"), priority: TaskPriority.URGENT }), TODAY)).toBe("Overdue by 3 days and urgent");
    expect(reasonFor(story({ status: TaskStatus.IN_PROGRESS }), TODAY)).toBe("Already in progress");
    expect(reasonFor(story({ priority: TaskPriority.HIGH }), TODAY)).toBe("High priority");
    expect(reasonFor(story(), TODAY)).toBe("Your earliest due date");
    expect(reasonFor(story({ dueDate: null }), TODAY)).toBe("Next on your list");
  });
});

describe("this week's progress", () => {
  it("uses Monday to Sunday", () => {
    expect(weekOf("2026-12-22")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekOf("2026-12-21")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekOf("2026-12-27")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekOf("2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });

  it("counts stories due this week, and how many are done", () => {
    const plan = planToday(
      [
        story({ dueDate: due("2026-12-21"), status: TaskStatus.DONE }),
        story({ dueDate: due("2026-12-27"), status: TaskStatus.DONE }),
        story({ dueDate: due("2026-12-23") }),
        story({ dueDate: due("2026-12-24"), dependencies: { openBlockers: 1 } }),
        story({ dueDate: due("2026-12-20") }), // last week
        story({ dueDate: due("2026-12-28") }), // next week
        story({ dueDate: null }),
      ],
      TODAY,
    );
    expect(plan.week).toEqual({ done: 2, total: 4 });
  });
});
