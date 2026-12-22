import { describe, expect, it } from "vitest";

import { MAX_POSITION, MIN_POSITION, planPosition, sortColumn, visibleAnchors, type Positioned } from "@/lib/positions";

const col = (...positions: number[]): Positioned[] => positions.map((position, i) => ({ $id: `c${i}`, position }));

/** Apply a plan and return the column order (ids) and positions. */
function apply(column: Positioned[], movedId: string, plan: ReturnType<typeof planPosition>) {
  const byId = new Map(column.filter((c) => c.$id !== movedId).map((c) => [c.$id, { ...c }]));
  for (const r of plan.renumber) byId.get(r.$id)!.position = r.position;
  byId.set(movedId, { $id: movedId, position: plan.position });
  const sorted = sortColumn(Array.from(byId.values()));
  return { order: sorted.map((c) => c.$id), positions: sorted.map((c) => c.position) };
}
const unique = (xs: number[]) => new Set(xs).size === xs.length;
const inRange = (xs: number[]) => xs.every((p) => Number.isInteger(p) && p >= MIN_POSITION && p <= MAX_POSITION);

describe("planPosition", () => {
  it("an empty column starts at the minimum", () => {
    expect(planPosition([], "m")).toEqual({ position: MIN_POSITION, renumber: [] });
  });

  it("appends after the highest card when there are no anchors (new stories)", () => {
    expect(planPosition(col(1000, 5000, 3000), "m")).toEqual({ position: 6000, renumber: [] });
  });

  it("three new stories in a row get three different, increasing positions", () => {
    let column: Positioned[] = [];
    for (const id of ["a", "b", "c"]) column = [...column, { $id: id, position: planPosition(column, id).position }];
    expect(column.map((c) => c.position)).toEqual([1000, 2000, 3000]);
  });

  it("goes between two neighbours without touching other cards", () => {
    const c = col(1000, 2000, 3000);
    const plan = planPosition(c, "m", { afterId: "c0", beforeId: "c1" });
    expect(plan).toEqual({ position: 1500, renumber: [] });
    expect(apply(c, "m", plan).order).toEqual(["c0", "m", "c1", "c2"]);
  });

  it("goes first and last", () => {
    expect(planPosition(col(3000, 4000), "m", { beforeId: "c0" }).position).toBe(2000);
    expect(planPosition(col(1000, 4000), "m", { beforeId: "c0" }).renumber.length).toBeGreaterThan(0); // no room before 1000
    expect(planPosition(col(3000, 4000), "m", { afterId: "c1" }).position).toBe(5000);
  });

  it("uses the full column: a hidden card between visible neighbours keeps its place and gets no duplicate", () => {
    // c1 is hidden from the user; they drop between visible c0 and c2.
    const c = col(1000, 1500, 2000);
    const plan = planPosition(c, "m", { afterId: "c0", beforeId: "c2" });
    const result = apply(c, "m", plan);
    expect(result.order).toEqual(["c0", "m", "c1", "c2"]);
    expect(unique(result.positions)).toBe(true);
  });

  it("renumbers when there is no space, keeping the order", () => {
    const c = col(1000, 1001, 1002);
    const plan = planPosition(c, "m", { afterId: "c0", beforeId: "c1" });
    const result = apply(c, "m", plan);
    expect(result.order).toEqual(["c0", "m", "c1", "c2"]);
    expect(unique(result.positions) && inRange(result.positions)).toBe(true);
  });

  it("repairs existing duplicate positions", () => {
    const c = col(2000, 2000, 2000);
    const result = apply(c, "m", planPosition(c, "m"));
    expect(result.order).toEqual(["c0", "c1", "c2", "m"]);
    expect(unique(result.positions)).toBe(true);
  });

  it("handles a column that has reached the 1,000,000 limit", () => {
    const c = col(999_000, 1_000_000);
    const plan = planPosition(c, "m"); // append: no room above the limit
    const result = apply(c, "m", plan);
    expect(result.order).toEqual(["c0", "c1", "m"]);
    expect(unique(result.positions) && inRange(result.positions)).toBe(true);
  });

  it("fits a large column (more than 1,000 cards) inside the range", () => {
    const c = Array.from({ length: 1500 }, (_, i) => ({ $id: `x${String(i).padStart(4, "0")}`, position: 1000 + i }));
    const result = apply(c, "m", planPosition(c, "m", { afterId: "x0000", beforeId: "x0001" }));
    expect(result.order[1]).toBe("m");
    expect(unique(result.positions) && inRange(result.positions)).toBe(true);
  });

  it("ignores the moved card itself and unknown anchors", () => {
    const c = [...col(1000, 2000), { $id: "m", position: 1500 }];
    expect(planPosition(c, "m", { afterId: "nope" }).position).toBe(3000);
  });
});

describe("visibleAnchors", () => {
  it("names the visible cards directly above and below", () => {
    const visible = [{ $id: "a" }, { $id: "m" }, { $id: "b" }];
    expect(visibleAnchors(visible, 1)).toEqual({ afterId: "a", beforeId: "b" });
    expect(visibleAnchors([{ $id: "m" }], 0)).toEqual({ afterId: null, beforeId: null });
  });
});
