import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACTIVE_MS,
  AWAY_MS,
  IDLE_MS,
  createLivePoller,
  isBusySnapshot,
  isLiveDataQuery,
  nextDelay,
  type LiveFetchResult,
} from "@/features/live-updates/lib/poller";
import { MAX_HOLD_MS, holdInteraction, isInteractionHeld } from "@/lib/interaction-lock";

const MIN = 60_000;

describe("nextDelay", () => {
  const mid = () => 0.5; // no jitter
  it("polls about every 30 seconds while the user is active", () => {
    expect(nextDelay({ idleMs: 0, errors: 0, random: mid })).toBe(ACTIVE_MS);
    expect(ACTIVE_MS).toBe(30_000);
  });
  it("slows down after 5 minutes idle, and more after 30 minutes", () => {
    expect(nextDelay({ idleMs: 5 * MIN, errors: 0, random: mid })).toBe(IDLE_MS);
    expect(nextDelay({ idleMs: 30 * MIN, errors: 0, random: mid })).toBe(AWAY_MS);
    expect(IDLE_MS).toBe(2 * MIN);
    expect(AWAY_MS).toBe(5 * MIN);
  });
  it("backs off after errors, capped at 5 minutes", () => {
    expect([1, 2, 3, 4, 9].map((errors) => nextDelay({ idleMs: 0, errors, random: mid }))).toEqual([60_000, 120_000, 240_000, AWAY_MS, AWAY_MS]);
  });
  it("adds at most ±10% jitter so tabs don't poll in step", () => {
    expect(nextDelay({ idleMs: 0, errors: 0, random: () => 0 })).toBe(27_000);
    expect(nextDelay({ idleMs: 0, errors: 0, random: () => 0.999999 })).toBeLessThanOrEqual(33_000);
  });
});

describe("isBusySnapshot", () => {
  const idle = { focusedTag: "BODY", focusedType: "", focusedEditable: false, overlayOpen: false, interactionHeld: false, mutating: 0 };
  it("is not busy on a plain page", () => {
    expect(isBusySnapshot(idle)).toBe(false);
  });
  it("is busy while typing in a text field, textarea, select or editable area", () => {
    expect(isBusySnapshot({ ...idle, focusedTag: "INPUT", focusedType: "text" })).toBe(true);
    expect(isBusySnapshot({ ...idle, focusedTag: "INPUT", focusedType: "search" })).toBe(true);
    expect(isBusySnapshot({ ...idle, focusedTag: "TEXTAREA" })).toBe(true);
    expect(isBusySnapshot({ ...idle, focusedTag: "SELECT" })).toBe(true);
    expect(isBusySnapshot({ ...idle, focusedTag: "DIV", focusedEditable: true })).toBe(true);
  });
  it("is not busy just because a checkbox or button has focus", () => {
    expect(isBusySnapshot({ ...idle, focusedTag: "INPUT", focusedType: "checkbox" })).toBe(false);
    expect(isBusySnapshot({ ...idle, focusedTag: "BUTTON" })).toBe(false);
  });
  it("is busy while a dialog, form or menu is open, a card is being dragged, or a save is running", () => {
    expect(isBusySnapshot({ ...idle, overlayOpen: true })).toBe(true);
    expect(isBusySnapshot({ ...idle, interactionHeld: true })).toBe(true);
    expect(isBusySnapshot({ ...idle, mutating: 1 })).toBe(true);
  });
});

describe("isLiveDataQuery", () => {
  it("refreshes shared workspace data", () => {
    for (const key of [["tasks", "w1"], ["task", "t1"], ["projects", "w1"], ["project", "p1"], ["members", "w1"], ["project-members", "p1"], ["project-access", "p1"], ["activities"], ["comments", "t1"], ["dependencies", "graph", "w1", null], ["workspace", "w1"], ["workspaces"], ["workspace-analytics", "w1"], ["project-analytics", "p1"], ["project-health", "p1", "w1"], ["insights", "bottlenecks", "w1", null], ["sprints", "p1"]]) {
      expect(isLiveDataQuery(key)).toBe(true);
    }
  });
  it("leaves alone the user, notifications (own check), search, invite info and on-demand impact checks", () => {
    for (const key of [["current"], ["notifications", "w1"], ["search", "w1", "x"], ["workspace-info", "w1", "c"], ["insights", "change-impact", "t1", {}]]) {
      expect(isLiveDataQuery(key)).toBe(false);
    }
  });
});

describe("interaction lock", () => {
  it("is held until every holder releases, and a release is idempotent", () => {
    expect(isInteractionHeld()).toBe(false);
    const a = holdInteraction();
    const b = holdInteraction();
    a();
    a();
    expect(isInteractionHeld()).toBe(true);
    b();
    expect(isInteractionHeld()).toBe(false);
  });
  it("expires a hold that is never released, so refreshes are delayed, never stopped", () => {
    vi.useFakeTimers();
    try {
      const release = holdInteraction();
      vi.advanceTimersByTime(MAX_HOLD_MS - 1);
      expect(isInteractionHeld()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(isInteractionHeld()).toBe(false);
      release();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("createLivePoller", () => {
  let results: LiveFetchResult[];
  let visible: boolean;
  let busy: boolean;
  let onData: ReturnType<typeof vi.fn>;
  let onInbox: ReturnType<typeof vi.fn>;
  let fetchTokens: ReturnType<typeof vi.fn>;

  const ok = (data: string, inbox = "i0"): LiveFetchResult => ({ status: "ok", data, inbox });
  const make = () =>
    createLivePoller({
      fetchTokens: fetchTokens as unknown as () => Promise<LiveFetchResult>,
      onDataChanged: onData as unknown as () => void,
      onInboxChanged: onInbox as unknown as () => void,
      isVisible: () => visible,
      isBusy: () => busy,
      random: () => 0.5,
    });
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    results = [];
    visible = true;
    busy = false;
    onData = vi.fn();
    onInbox = vi.fn();
    fetchTokens = vi.fn(async () => results.shift() ?? results[results.length - 1] ?? ok("d0"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("checks at once, then every 30 seconds, and the first answer is only a baseline", async () => {
    results = [ok("d0"), ok("d0"), ok("d0")];
    const p = make();
    p.start();
    await advance(0);
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    await advance(ACTIVE_MS - 1);
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    expect(onData).not.toHaveBeenCalled();
    p.stop();
  });

  it("refreshes data only when the data token changes, and notifications only when the inbox token changes", async () => {
    results = [ok("d0", "i0"), ok("d1", "i0"), ok("d1", "i1"), ok("d1", "i1")];
    const p = make();
    p.start();
    await advance(0);
    await advance(ACTIVE_MS);
    expect(onData).toHaveBeenCalledTimes(1);
    expect(onInbox).not.toHaveBeenCalled();
    await advance(ACTIVE_MS);
    expect(onData).toHaveBeenCalledTimes(1);
    expect(onInbox).toHaveBeenCalledTimes(1);
    await advance(ACTIVE_MS);
    expect(onData).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("slows down when idle and speeds up again on the next input", async () => {
    const p = make();
    p.start();
    await advance(0);
    await advance(5 * MIN); // 10 checks at 30 s while "active" (no input yet counts from start)
    const atIdle = fetchTokens.mock.calls.length;
    await advance(IDLE_MS - 1);
    // idle now: next check is 2 minutes after the previous one, not 30 s
    expect(fetchTokens.mock.calls.length).toBeLessThanOrEqual(atIdle + 1);
    await advance(30 * MIN);
    const atAway = fetchTokens.mock.calls.length;
    await advance(AWAY_MS - 1);
    expect(fetchTokens.mock.calls.length).toBeLessThanOrEqual(atAway + 1);
    const before = fetchTokens.mock.calls.length;
    p.noteInput();
    await advance(2_000);
    expect(fetchTokens.mock.calls.length).toBe(before + 1);
    p.stop();
  });

  it("does not poll while the tab is hidden, and checks on return if the last check is old", async () => {
    const p = make();
    p.start();
    await advance(0);
    visible = false;
    p.visibilityChanged();
    await advance(10 * MIN);
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    visible = true;
    p.visibilityChanged();
    await advance(0);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("waits for the user to finish dragging, typing or a form before refreshing", async () => {
    results = [ok("d0"), ok("d1"), ok("d2"), ok("d2")];
    const p = make();
    p.start();
    await advance(0);
    busy = true;
    await advance(ACTIVE_MS); // d1 seen while busy
    await advance(ACTIVE_MS); // d2 seen while still busy
    expect(onData).not.toHaveBeenCalled();
    busy = false;
    await advance(1_000);
    expect(onData).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("stops for good when signed out or access is lost", async () => {
    results = [ok("d0"), { status: "stop" }];
    const p = make();
    p.start();
    await advance(0);
    await advance(ACTIVE_MS);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    await advance(30 * MIN);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    expect(p.stopped).toBe(true);
    p.visibilityChanged();
    p.noteInput();
    await advance(MIN);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
  });

  it("backs off after errors and returns to 30 seconds after a success", async () => {
    results = [ok("d0"), { status: "error" }, { status: "error" }, ok("d0"), ok("d0")];
    const p = make();
    p.start();
    await advance(0); // ok
    await advance(ACTIVE_MS); // error 1 -> next in 60 s
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    p.noteInput(); // input must not cut an error backoff short
    await advance(60_000 - 1);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
    await advance(1); // error 2 -> next in 120 s
    expect(fetchTokens).toHaveBeenCalledTimes(3);
    await advance(120_000); // ok -> back to 30 s
    expect(fetchTokens).toHaveBeenCalledTimes(4);
    await advance(ACTIVE_MS);
    expect(fetchTokens).toHaveBeenCalledTimes(5);
    expect(onData).not.toHaveBeenCalled();
    p.stop();
  });

  it("never runs two checks at once", async () => {
    let release!: () => void;
    fetchTokens = vi.fn(() => new Promise<LiveFetchResult>((r) => (release = () => r(ok("d0")))));
    const p = make();
    p.start();
    await advance(0);
    visible = false;
    p.visibilityChanged();
    visible = true;
    p.visibilityChanged();
    p.noteInput();
    await advance(ACTIVE_MS * 3);
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    release();
    await advance(0);
    p.stop();
  });
});
