/**
 * Story positions within a Kanban column (a workspace + status).
 *
 * Positions are integers in [MIN_POSITION, MAX_POSITION] (the range the
 * bulk-update API accepts). A moved or new card gets a position between its
 * neighbours when there is room; otherwise the whole column, including cards
 * hidden by filters or private projects, is renumbered evenly. Duplicate
 * positions (from older data) are repaired by renumbering too.
 *
 * Pure: the server applies the plan (src/features/tasks/server/route.ts).
 */

export const MIN_POSITION = 1000;
export const MAX_POSITION = 1_000_000;
export const POSITION_STEP = 1000;

export interface Positioned {
  $id: string;
  position: number;
}

export interface MoveAnchor {
  /** The card that will be directly above (visible to the user), if any. */
  afterId?: string | null;
  /** The card that will be directly below (visible to the user), if any. */
  beforeId?: string | null;
}

export interface PositionPlan {
  /** The moved or new card's position. */
  position: number;
  /** Other cards whose position must change (only when renumbering). */
  renumber: Positioned[];
}

/** Column order: position, then id, so equal positions still sort stably. */
export function sortColumn<T extends Positioned>(cards: readonly T[]): T[] {
  return [...cards].sort((a, b) => a.position - b.position || (a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0));
}

const needsRepair = (sorted: readonly Positioned[]) =>
  sorted.some((c, i) =>
    !Number.isInteger(c.position) ||
    c.position < MIN_POSITION ||
    c.position > MAX_POSITION ||
    (i > 0 && c.position === sorted[i - 1].position),
  );

/**
 * Where a card goes in `column` (every other card in the destination column,
 * hidden ones included, never the card itself). Without anchors it goes last.
 */
export function planPosition(column: readonly Positioned[], movedId: string, anchor: MoveAnchor = {}): PositionPlan {
  const sorted = sortColumn(column.filter((c) => c.$id !== movedId));

  let index = sorted.length;
  const afterIndex = anchor.afterId ? sorted.findIndex((c) => c.$id === anchor.afterId) : -1;
  const beforeIndex = anchor.beforeId ? sorted.findIndex((c) => c.$id === anchor.beforeId) : -1;
  if (afterIndex >= 0) index = afterIndex + 1;
  else if (beforeIndex >= 0) index = beforeIndex;

  if (!needsRepair(sorted)) {
    const lo = index > 0 ? sorted[index - 1].position : MIN_POSITION - 1;
    const hi = index < sorted.length ? sorted[index].position : MAX_POSITION + 1;
    if (hi - lo >= 2) {
      let position: number;
      if (index === sorted.length) position = Math.min(lo + POSITION_STEP, MAX_POSITION); // last (or empty)
      else if (index === 0) position = Math.max(hi - POSITION_STEP, MIN_POSITION); // first
      else position = Math.floor((lo + hi) / 2); // between two cards
      if (sorted.length === 0) position = MIN_POSITION;
      return { position, renumber: [] };
    }
  }

  // No room (or broken data): renumber the whole column evenly, keeping its order.
  const ordered: Positioned[] = [...sorted];
  ordered.splice(index, 0, { $id: movedId, position: Number.NaN });
  const n = ordered.length;
  const step = n <= 1 ? POSITION_STEP : Math.min(POSITION_STEP, Math.floor((MAX_POSITION - MIN_POSITION) / (n - 1)));
  if (step < 1) throw new Error("This column has too many stories to reorder");

  let position = MIN_POSITION;
  const renumber: Positioned[] = [];
  ordered.forEach((card, i) => {
    const next = MIN_POSITION + i * step;
    if (card.$id === movedId) position = next;
    else if (card.position !== next) renumber.push({ $id: card.$id, position: next });
  });
  return { position, renumber };
}

/**
 * The visible neighbours of the card at `index` in the visible destination
 * column after the drop (the moved card included at `index`).
 */
export function visibleAnchors(visibleColumn: readonly { $id: string }[], index: number): Required<MoveAnchor> {
  return {
    afterId: index > 0 ? visibleColumn[index - 1]?.$id ?? null : null,
    beforeId: visibleColumn[index + 1]?.$id ?? null,
  };
}
