"use client";

/**
 * Remembers what happened to each AI proposal card, keyed by the tool call
 * ID, for the lifetime of the browser tab (BUG-05).
 *
 * The cards are re-mounted whenever the assistant panel is closed and
 * reopened, so component state alone would bring a "Create Story" button
 * back after the story was created. The stored `requestKey` is sent as the
 * idempotency key, so even a second request for the same proposal returns
 * the existing story instead of creating a duplicate.
 */

export interface ProposalRecord {
  requestKey: string;
  createdTaskIds: string[];
  done: boolean;
}

const STORAGE_KEY = "jm-ai-proposals";

const memory = new Map<string, ProposalRecord>();

function load(): Record<string, ProposalRecord> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function save(id: string, record: ProposalRecord) {
  memory.set(id, record);
  if (typeof window === "undefined") return;
  try {
    const all = load();
    all[id] = record;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage full or disabled: the in-memory copy still prevents repeats.
  }
}

/** A short random key that is a valid Appwrite document ID prefix. */
function newRequestKey() {
  const raw =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `ai${raw.replace(/-/g, "").slice(0, 22)}`;
}

export function getProposal(id: string): ProposalRecord {
  const existing = memory.get(id) ?? load()[id];
  if (existing) {
    memory.set(id, existing);
    return existing;
  }
  const record: ProposalRecord = { requestKey: newRequestKey(), createdTaskIds: [], done: false };
  save(id, record);
  return record;
}

export function markCreated(id: string, taskId: string, done: boolean) {
  const record = getProposal(id);
  const next: ProposalRecord = {
    ...record,
    createdTaskIds: record.createdTaskIds.includes(taskId)
      ? record.createdTaskIds
      : [...record.createdTaskIds, taskId],
    done: record.done || done,
  };
  save(id, next);
  return next;
}

/** The idempotency key for item `index` of a proposal (0 = the story itself). */
export function requestIdFor(id: string, index = 0) {
  return `${getProposal(id).requestKey}-${index}`;
}
