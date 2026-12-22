/**
 * Blocked stories in a dependency graph that belong to the project being
 * viewed. Linked stories from other projects are still drawn in the map
 * (marked outsideProject) but are not counted as this project's blocked work.
 */
export function countBlockedInProject(nodes: ReadonlyArray<{ blocked: boolean; outsideProject?: boolean }>): number {
  return nodes.filter((n) => n.blocked && !n.outsideProject).length;
}
