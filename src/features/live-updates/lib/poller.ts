/**
 * Live updates: a light poller for the "has anything changed?" check.
 *
 * - Checks only while the tab is visible: about every 30 s while the user is
 *   active, every 2 min after 5 min without input, every 5 min after 30 min.
 * - Backs off after errors (60 s, 120 s, 240 s, then 5 min) and stops for
 *   good when the server says the session or the access is gone.
 * - The first answer is only a baseline. When a token changes, the refresh
 *   waits until the user is not busy (dragging, typing, a form or menu open,
 *   a save running), so nothing is interrupted.
 *
 * Pure apart from timers, so it is unit-tested with fake timers.
 */

export const ACTIVE_MS = 30_000;
export const IDLE_MS = 2 * 60_000;
export const AWAY_MS = 5 * 60_000;
const IDLE_AFTER_MS = 5 * 60_000;
const AWAY_AFTER_MS = 30 * 60_000;
/** How soon to check again when the user comes back after being idle. */
const RESUME_MS = 1_000;
/** How often a pending refresh re-checks whether the user is still busy. */
const BUSY_RETRY_MS = 1_000;

export type LiveFetchResult =
  | { status: "ok"; data: string; inbox: string }
  /** 401/403/404: signed out, removed, or the workspace is gone. */
  | { status: "stop" }
  | { status: "error" };

export function nextDelay({ idleMs, errors, random }: { idleMs: number; errors: number; random: () => number }): number {
  let base = idleMs >= AWAY_AFTER_MS ? AWAY_MS : idleMs >= IDLE_AFTER_MS ? IDLE_MS : ACTIVE_MS;
  if (errors > 0) base = Math.min(AWAY_MS, Math.max(base, ACTIVE_MS * 2 ** errors));
  const jitter = 0.9 + 0.2 * Math.min(Math.max(random(), 0), 0.999999);
  return Math.min(Math.round(base * jitter), Math.round(AWAY_MS * 1.1));
}

export interface BusySnapshot {
  focusedTag: string;
  focusedType: string;
  focusedEditable: boolean;
  /** A dialog, sheet, menu, listbox or popover is open. */
  overlayOpen: boolean;
  /** A drag (or another registered interaction) is in progress. */
  interactionHeld: boolean;
  /** Number of saves still running. */
  mutating: number;
}

const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

export function isBusySnapshot(s: BusySnapshot): boolean {
  if (s.interactionHeld || s.overlayOpen || s.mutating > 0 || s.focusedEditable) return true;
  const tag = s.focusedTag.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUTS.has(s.focusedType.toLowerCase());
  return false;
}

/** Shared workspace data that a teammate's change can affect. */
const LIVE_KEYS = new Set([
  "tasks", "task", "projects", "project", "project-members", "project-access", "members",
  "workspace", "workspaces", "workspace-analytics", "project-analytics", "project-health",
  "activities", "comments", "dependencies", "insights", "sprints", "epics",
]);

export function isLiveDataQuery(queryKey: readonly unknown[]): boolean {
  const [root, second] = queryKey;
  if (typeof root !== "string" || !LIVE_KEYS.has(root)) return false;
  // Impact checks run on demand for a story being edited; never re-run them in the background.
  if (root === "insights" && second === "change-impact") return false;
  return true;
}

export interface LivePollerDeps {
  fetchTokens: () => Promise<LiveFetchResult>;
  onDataChanged: () => void;
  onInboxChanged: () => void;
  isVisible: () => boolean;
  isBusy: () => boolean;
  random?: () => number;
}

export function createLivePoller(deps: LivePollerDeps) {
  const random = deps.random ?? Math.random;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dueAt = 0;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let started = false;
  let inFlight = false;
  let errors = 0;
  let lastCheckAt = 0;
  let lastInputAt = Date.now();
  let baseline: { data: string; inbox: string } | null = null;
  let pendingData = false;
  let pendingInbox = false;

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const schedule = (ms: number) => {
    clear();
    if (stopped || !deps.isVisible()) return;
    dueAt = Date.now() + ms;
    timer = setTimeout(() => {
      timer = undefined;
      void check();
    }, ms);
  };

  const flush = () => {
    if (flushTimer !== undefined) clearTimeout(flushTimer);
    flushTimer = undefined;
    if (stopped || (!pendingData && !pendingInbox)) return;
    if (!deps.isVisible()) return; // applied when the tab is visible again
    if (deps.isBusy()) {
      flushTimer = setTimeout(flush, BUSY_RETRY_MS);
      return;
    }
    if (pendingData) {
      pendingData = false;
      deps.onDataChanged();
    }
    if (pendingInbox) {
      pendingInbox = false;
      deps.onInboxChanged();
    }
  };

  async function check() {
    if (stopped || inFlight || !deps.isVisible()) return;
    inFlight = true;
    lastCheckAt = Date.now();
    let result: LiveFetchResult;
    try {
      result = await deps.fetchTokens();
    } catch {
      result = { status: "error" };
    }
    inFlight = false;
    if (stopped) return;
    if (result.status === "stop") {
      stop();
      return;
    }
    if (result.status === "error") {
      errors += 1;
    } else {
      errors = 0;
      if (baseline) {
        if (result.data !== baseline.data) pendingData = true;
        if (result.inbox !== baseline.inbox) pendingInbox = true;
      }
      baseline = { data: result.data, inbox: result.inbox };
      flush();
    }
    schedule(nextDelay({ idleMs: Date.now() - lastInputAt, errors, random }));
  }

  function stop() {
    stopped = true;
    clear();
    if (flushTimer !== undefined) clearTimeout(flushTimer);
    flushTimer = undefined;
  }

  return {
    start() {
      if (started || stopped) return;
      started = true;
      lastInputAt = Date.now();
      schedule(0);
    },
    stop,
    /** Call on `visibilitychange`. */
    visibilityChanged() {
      if (stopped || !started) return;
      if (!deps.isVisible()) {
        clear();
        return;
      }
      flush();
      if (inFlight || timer !== undefined) return;
      const since = Date.now() - lastCheckAt;
      schedule(errors > 0 ? nextDelay({ idleMs: 0, errors, random }) : Math.max(0, ACTIVE_MS - since));
    },
    /** Call (throttled) on user input. Brings an idle schedule back to normal. */
    noteInput() {
      if (stopped || !started) return;
      lastInputAt = Date.now();
      if (errors > 0 || inFlight || timer === undefined) return;
      if (dueAt - Date.now() > ACTIVE_MS) schedule(RESUME_MS);
    },
    get stopped() {
      return stopped;
    },
  };
}
