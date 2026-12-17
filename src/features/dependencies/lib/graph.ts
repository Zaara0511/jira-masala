/**
 * Story dependency graph (pure; no I/O).
 *
 * An edge `blocker → blocked` means "blocked cannot finish (or start) until
 * blocker is done". The graph must stay acyclic: a cycle would mean no
 * story in it could ever be started.
 *
 * Complexity, with V stories and E dependencies in a workspace:
 *   buildGraph                O(V + E)
 *   wouldCreateCycle          O(V + E)  one DFS from the would-be blocked story
 *   downstream / upstream     O(V + E)  BFS
 *   longestChains             O(V + E)  topological order + DP (Kahn)
 *   findCycle                 O(V + E)  colour DFS (used to verify after writes)
 * All traversals are iterative (no recursion depth limits).
 */

export interface DependencyEdge {
  blockerId: string;
  blockedId: string;
}

export interface Graph {
  /** blocker → stories it blocks */
  blocks: Map<string, Set<string>>;
  /** blocked → stories blocking it */
  blockedBy: Map<string, Set<string>>;
}

export function buildGraph(edges: DependencyEdge[]): Graph {
  const blocks = new Map<string, Set<string>>();
  const blockedBy = new Map<string, Set<string>>();
  for (const { blockerId, blockedId } of edges) {
    if (!blocks.has(blockerId)) blocks.set(blockerId, new Set());
    if (!blockedBy.has(blockedId)) blockedBy.set(blockedId, new Set());
    blocks.get(blockerId)!.add(blockedId);
    blockedBy.get(blockedId)!.add(blockerId);
  }
  return { blocks, blockedBy };
}

/** Is `to` reachable from `from` following "blocks" edges? */
export function reaches(graph: Graph, from: string, to: string): boolean {
  if (from === to) return true;
  const stack = [from];
  const seen = new Set<string>([from]);
  while (stack.length) {
    const node = stack.pop()!;
    for (const next of Array.from(graph.blocks.get(node) ?? [])) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

export type EdgeProblem = "self" | "duplicate" | "cycle";

/**
 * Adding blocker → blocked creates a cycle exactly when `blocked` already
 * (transitively) blocks `blocker`.
 */
export function validateNewEdge(edges: DependencyEdge[], blockerId: string, blockedId: string): EdgeProblem | null {
  if (blockerId === blockedId) return "self";
  if (edges.some((e) => e.blockerId === blockerId && e.blockedId === blockedId)) return "duplicate";
  if (reaches(buildGraph(edges), blockedId, blockerId)) return "cycle";
  return null;
}

/** The path blocked → … → blocker that a new edge would close, for error messages. */
export function cyclePath(edges: DependencyEdge[], blockerId: string, blockedId: string): string[] | null {
  const graph = buildGraph(edges);
  const parent = new Map<string, string | null>([[blockedId, null]]);
  const queue = [blockedId];
  while (queue.length) {
    const node = queue.shift()!;
    if (node === blockerId) {
      const path: string[] = [];
      for (let n: string | null = node; n !== null; n = parent.get(n) ?? null) path.unshift(n);
      return path;
    }
    for (const next of Array.from(graph.blocks.get(node) ?? [])) {
      if (!parent.has(next)) {
        parent.set(next, node);
        queue.push(next);
      }
    }
  }
  return null;
}

/** Any cycle in the graph (null if acyclic). Used to verify state after concurrent writes. */
export function findCycle(edges: DependencyEdge[]): string[] | null {
  const graph = buildGraph(edges);
  const nodes = new Set<string>();
  for (const e of edges) {
    nodes.add(e.blockerId);
    nodes.add(e.blockedId);
  }
  const state = new Map<string, 1 | 2>(); // 1 = on stack, 2 = done
  for (const start of Array.from(nodes)) {
    if (state.has(start)) continue;
    const stack: Array<{ node: string; it: Iterator<string> }> = [{ node: start, it: (graph.blocks.get(start) ?? new Set<string>()).values() }];
    const path = [start];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = top.it.next();
      if (next.done) {
        state.set(top.node, 2);
        stack.pop();
        path.pop();
        continue;
      }
      const child = next.value;
      if (state.get(child) === 1) return [...path.slice(path.indexOf(child)), child];
      if (!state.has(child)) {
        state.set(child, 1);
        path.push(child);
        stack.push({ node: child, it: (graph.blocks.get(child) ?? new Set<string>()).values() });
      }
    }
  }
  return null;
}

function bfs(adjacency: Map<string, Set<string>>, start: string): Map<string, number> {
  const depth = new Map<string, number>();
  const queue: Array<[string, number]> = [[start, 0]];
  const seen = new Set([start]);
  while (queue.length) {
    const [node, d] = queue.shift()!;
    for (const next of Array.from(adjacency.get(node) ?? [])) {
      if (seen.has(next)) continue;
      seen.add(next);
      depth.set(next, d + 1);
      queue.push([next, d + 1]);
    }
  }
  return depth;
}

/** Stories that (transitively) wait on `id`, with their distance (1 = direct). */
export const downstream = (graph: Graph, id: string) => bfs(graph.blocks, id);

/** Stories that (transitively) must finish before `id`, with distance (1 = direct). */
export const upstream = (graph: Graph, id: string) => bfs(graph.blockedBy, id);

/**
 * Longest dependency chain ending at each node, counted in stories
 * (a story with no blockers has length 1). Only nodes in `include` are
 * considered (e.g. unfinished stories), so finished work does not lengthen
 * chains. Returns the chain for the longest one too.
 */
export function longestChains(edges: DependencyEdge[], include: (id: string) => boolean) {
  const kept = edges.filter((e) => include(e.blockerId) && include(e.blockedId));
  const graph = buildGraph(kept);
  const nodes = new Set<string>();
  for (const e of kept) {
    nodes.add(e.blockerId);
    nodes.add(e.blockedId);
  }
  const indegree = new Map<string, number>();
  for (const n of Array.from(nodes)) indegree.set(n, graph.blockedBy.get(n)?.size ?? 0);
  const length = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const queue = Array.from(nodes).filter((n) => indegree.get(n) === 0);
  for (const n of queue) {
    length.set(n, 1);
    prev.set(n, null);
  }
  while (queue.length) {
    const node = queue.shift()!;
    for (const next of Array.from(graph.blocks.get(node) ?? [])) {
      if ((length.get(node) ?? 1) + 1 > (length.get(next) ?? 0)) {
        length.set(next, (length.get(node) ?? 1) + 1);
        prev.set(next, node);
      }
      indegree.set(next, (indegree.get(next) ?? 1) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  let end: string | null = null;
  for (const [n, len] of Array.from(length.entries())) {
    if (end === null || len > length.get(end)!) end = n;
  }
  const chain: string[] = [];
  for (let n: string | null = end; n !== null; n = prev.get(n) ?? null) chain.unshift(n);
  return { length, longest: chain };
}
