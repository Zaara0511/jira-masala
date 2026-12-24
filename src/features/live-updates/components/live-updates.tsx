"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { isInteractionHeld } from "@/lib/interaction-lock";
import { client } from "@/lib/rpc";

import { createLivePoller, isBusySnapshot, isLiveDataQuery, type LiveFetchResult } from "../lib/poller";

/** Open dialogs, sheets, menus, listboxes and popovers (Radix sets these roles/attributes). */
const OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

function domIsBusy(mutating: number): boolean {
  const el = document.activeElement as HTMLElement | null;
  return isBusySnapshot({
    focusedTag: el?.tagName ?? "",
    focusedType: (el as HTMLInputElement | null)?.type ?? "",
    focusedEditable: !!el?.isContentEditable,
    overlayOpen: document.querySelector(OVERLAY_SELECTOR) !== null,
    interactionHeld: isInteractionHeld(),
    mutating,
  });
}

/**
 * Shows teammates' changes without a refresh (see lib/poller.ts and
 * server/change-token.ts). Renders nothing. Mounted once in the dashboard
 * layout; it stops when the workspace changes, on sign-out (401) and when
 * access is lost (403/404).
 */
export function LiveUpdates() {
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!workspaceId) return;

    const fetchTokens = async (): Promise<LiveFetchResult> => {
      const res = await client.api.live.$get({ query: { workspaceId } });
      if (res.status === 401 || res.status === 403 || res.status === 404) return { status: "stop" };
      if (!res.ok) return { status: "error" };
      const { data } = (await res.json()) as { data: { data: string; inbox: string } };
      return { status: "ok", data: data.data, inbox: data.inbox };
    };

    const poller = createLivePoller({
      fetchTokens,
      onDataChanged: () => {
        void queryClient.invalidateQueries({ predicate: (q) => isLiveDataQuery(q.queryKey) });
      },
      onInboxChanged: () => {
        void queryClient.invalidateQueries({ queryKey: ["notifications", workspaceId] });
      },
      isVisible: () => document.visibilityState === "visible",
      isBusy: () => domIsBusy(queryClient.isMutating()),
    });

    let lastInput = 0;
    const onInput = () => {
      const now = Date.now();
      if (now - lastInput < 1_000) return;
      lastInput = now;
      poller.noteInput();
    };
    const onVisibility = () => poller.visibilityChanged();

    document.addEventListener("visibilitychange", onVisibility);
    for (const e of INPUT_EVENTS) window.addEventListener(e, onInput, { passive: true, capture: true });
    poller.start();

    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisibility);
      for (const e of INPUT_EVENTS) window.removeEventListener(e, onInput, { capture: true });
    };
  }, [workspaceId, queryClient]);

  return null;
}
