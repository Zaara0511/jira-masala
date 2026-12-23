"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { browserTimeZone } from "@/lib/dates";

import type { AutofillErrorCode, AutofillResult } from "../lib/autofill";

export interface AutofillRequest {
  workspaceId: string;
  idea: string;
  currentProjectId?: string | null;
  /** Skip the server's saved answer (Try again). */
  fresh?: boolean;
  filled: Record<string, string | number | null | undefined>;
}

export type AutofillState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done" }
  | { status: "cancelled" }
  | { status: "error"; code: AutofillErrorCode };

const codeFor = (status: number, body: unknown): AutofillErrorCode => {
  const code = (body as { code?: string } | null)?.code;
  if (code) return code as AutofillErrorCode;
  if (status === 401 || status === 403) return "FORBIDDEN";
  if (status === 400) return "INVALID";
  if (status === 429) return "RATE_LIMITED";
  if (status === 504) return "AI_TIMEOUT";
  return "FAILED";
};

/**
 * One auto-fill request at a time. `run` resolves with the result once
 * (or null), so the caller applies it exactly once, outside any effect:
 * a refetch or re-render can never apply it again. A newer run or Cancel
 * makes an older reply be ignored, and aborts its request (which also
 * stops the AI call on the server).
 */
export function useAutofill() {
  const [state, setState] = useState<AutofillState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const seq = useRef(0);

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(async (request: AutofillRequest): Promise<AutofillResult | null> => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    const id = ++seq.current;
    setState({ status: "loading" });

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ status: "error", code: "OFFLINE" });
      return null;
    }
    try {
      const res = await fetch("/api/ai/autofill", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-timezone": browserTimeZone() },
        body: JSON.stringify({ ...request, timeZone: browserTimeZone() }),
        signal: mine.signal,
      });
      const body = await res.json().catch(() => null);
      if (id !== seq.current) return null;
      if (!res.ok) {
        setState({ status: "error", code: codeFor(res.status, body) });
        return null;
      }
      const data = (body as { data?: AutofillResult } | null)?.data;
      if (!data) {
        setState({ status: "error", code: "AI_UNUSABLE" });
        return null;
      }
      setState({ status: "done" });
      return data;
    } catch {
      if (id !== seq.current || mine.signal.aborted) return null;
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      setState({ status: "error", code: offline ? "OFFLINE" : "FAILED" });
      return null;
    }
  }, []);

  const cancel = useCallback(() => {
    seq.current++;
    controller.current?.abort();
    controller.current = null;
    setState({ status: "cancelled" });
  }, []);

  return { state, run, cancel, isLoading: state.status === "loading" };
}
