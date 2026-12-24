/**
 * A tiny shared flag for interactions that a background refresh must never
 * interrupt, such as dragging a card on the board. Each holder gets its own
 * release function; the flag is held until every holder has released.
 * A hold that is never released (a missed drag-end event) expires after
 * MAX_HOLD_MS, so it can only delay background refreshes, never stop them.
 */
export const MAX_HOLD_MS = 2 * 60_000;

const holders = new Map<number, number>();
let nextId = 1;

export function holdInteraction(): () => void {
  const id = nextId++;
  holders.set(id, Date.now());
  return () => {
    holders.delete(id);
  };
}

export function isInteractionHeld(): boolean {
  const now = Date.now();
  for (const [id, since] of holders) {
    if (now - since < MAX_HOLD_MS) return true;
    holders.delete(id);
  }
  return false;
}
