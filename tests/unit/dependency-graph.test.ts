import { describe, expect, it } from "vitest";

import {
  buildGraph,
  cyclePath,
  downstream,
  findCycle,
  longestChains,
  reaches,
  upstream,
  validateNewEdge,
  type DependencyEdge,
} from "@/features/dependencies/lib/graph";

const e = (blockerId: string, blockedId: string): DependencyEdge => ({ blockerId, blockedId });
// Authentication API → User Login → Dashboard → Analytics
const chain = [e("auth", "login"), e("login", "dash"), e("dash", "analytics")];

describe("dependency graph", () => {
  it("builds adjacency both ways", () => {
    const g = buildGraph(chain);
    expect(Array.from(g.blocks.get("auth")!)).toEqual(["login"]);
    expect(Array.from(g.blockedBy.get("analytics")!)).toEqual(["dash"]);
  });

  it("rejects self links, duplicates and cycles", () => {
    expect(validateNewEdge(chain, "auth", "auth")).toBe("self");
    expect(validateNewEdge(chain, "auth", "login")).toBe("duplicate");
    expect(validateNewEdge(chain, "analytics", "auth")).toBe("cycle"); // closes the loop
    expect(validateNewEdge(chain, "login", "auth")).toBe("cycle"); // 2-cycle
    expect(validateNewEdge(chain, "auth", "analytics")).toBeNull(); // a shortcut is fine
  });

  it("explains the cycle a new link would close", () => {
    expect(cyclePath(chain, "analytics", "auth")).toEqual(["auth", "login", "dash", "analytics"]);
  });

  it("finds an existing cycle (post-write verification)", () => {
    expect(findCycle(chain)).toBeNull();
    const cyclic = [...chain, e("analytics", "auth")];
    const cycle = findCycle(cyclic)!;
    expect(cycle[0]).toBe(cycle[cycle.length - 1]);
    expect(new Set(cycle)).toEqual(new Set(["auth", "login", "dash", "analytics"]));
  });

  it("handles diamonds: multiple paths are not cycles", () => {
    const diamond = [e("a", "b"), e("a", "c"), e("b", "d"), e("c", "d")];
    expect(findCycle(diamond)).toBeNull();
    expect(validateNewEdge(diamond, "d", "a")).toBe("cycle");
    expect(downstream(buildGraph(diamond), "a")).toEqual(new Map([["b", 1], ["c", 1], ["d", 2]]));
  });

  it("finds transitive downstream and upstream with distances", () => {
    const g = buildGraph(chain);
    expect(downstream(g, "auth")).toEqual(new Map([["login", 1], ["dash", 2], ["analytics", 3]]));
    expect(upstream(g, "analytics")).toEqual(new Map([["dash", 1], ["login", 2], ["auth", 3]]));
    expect(reaches(g, "auth", "analytics")).toBe(true);
    expect(reaches(g, "analytics", "auth")).toBe(false);
  });

  it("longest chain ignores finished stories", () => {
    expect(longestChains(chain, () => true).longest).toEqual(["auth", "login", "dash", "analytics"]);
    expect(longestChains(chain, (id) => id !== "auth").longest).toEqual(["login", "dash", "analytics"]);
  });

  it("scales linearly enough for a large workspace (5,000 links)", () => {
    const edges: DependencyEdge[] = [];
    for (let i = 0; i < 5000; i++) edges.push(e(`s${i}`, `s${i + 1}`));
    const t0 = performance.now();
    expect(validateNewEdge(edges, "s5000", "s0")).toBe("cycle");
    expect(longestChains(edges, () => true).longest).toHaveLength(5001);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
