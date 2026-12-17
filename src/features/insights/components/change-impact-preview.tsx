"use client";

import { useEffect, useMemo, useState } from "react";
import { Info, Loader2, TriangleAlert } from "lucide-react";

import { TaskStatus } from "@/features/tasks/types";
import { cn } from "@/lib/utils";
import { toDateKey } from "@/lib/dates";

import { useChangeImpact, type ProposedChanges } from "../api/use-change-impact";

interface ChangeImpactPreviewProps {
  taskId: string;
  original: { assigneeId: string; dueDate?: string | null; weight?: number | null; status: TaskStatus };
  /** Current form values; dueDate as a YYYY-MM-DD key. */
  current: { assigneeId?: string; dueDate?: string | null; weight?: number | null; status?: TaskStatus };
}

const LEVEL_STYLE = {
  warning: "border-destructive/40 bg-destructive/5",
  caution: "border-amber-500/40 bg-amber-500/5",
  info: "border-border bg-muted/40",
  none: "border-border bg-muted/40",
} as const;

/** Wait until the user stops changing values before asking the server. */
function useDebounced<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Shows, before saving, what a change to assignee, due date, weight or status
 * does to people's workload and to the deadline. Read-only: it never saves.
 */
export const ChangeImpactPreview = ({ taskId, original, current }: ChangeImpactPreviewProps) => {
  const changes = useMemo<ProposedChanges>(() => {
    const c: ProposedChanges = {};
    if (current.assigneeId && current.assigneeId !== original.assigneeId) c.assigneeId = current.assigneeId;
    const due = current.dueDate ?? null;
    if (due && due !== toDateKey(original.dueDate ?? undefined)) c.dueDate = due;
    const weight = current.weight === undefined || current.weight === null || Number.isNaN(current.weight) ? null : Number(current.weight);
    if (weight !== null && weight !== (original.weight ?? null)) c.weight = weight;
    if (current.status && current.status !== original.status) c.status = current.status;
    return c;
  }, [current.assigneeId, current.dueDate, current.weight, current.status, original]);

  const debounced = useDebounced(changes);
  const hasChanges = Object.keys(changes).length > 0;
  const { data, isFetching, isError } = useChangeImpact(taskId, debounced);

  if (!hasChanges) return null;

  return (
    <section
      aria-live="polite"
      aria-label="Impact of this change"
      className={cn("rounded-md border p-3 text-sm", LEVEL_STYLE[data?.level ?? "none"])}
    >
      <div className="mb-1.5 flex items-center gap-2">
        {data?.level === "warning" || data?.level === "caution" ? (
          <TriangleAlert className={cn("size-4", data.level === "warning" ? "text-destructive" : "text-amber-600")} aria-hidden />
        ) : (
          <Info className="size-4 text-muted-foreground" aria-hidden />
        )}
        <h3 className="font-medium">Impact of this change</h3>
        {isFetching && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Updating" />}
      </div>
      {isError ? (
        <p className="text-muted-foreground">The impact preview is unavailable right now. You can still save.</p>
      ) : !data ? (
        <p className="text-muted-foreground">Working out the effect…</p>
      ) : data.notes.length === 0 ? (
        <p className="text-muted-foreground">No measurable effect on workload or the deadline.</p>
      ) : (
        <ul className="space-y-1">
          {data.notes.map((note) => (
            <li key={note.message} className="flex gap-2">
              <span className="min-w-0 flex-1">{note.message}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{note.certainty === "estimate" ? "estimate" : "calculated"}</span>
            </li>
          ))}
        </ul>
      )}
      {data && (data.dependencies.direct.length > 0 || data.dependencies.downstream.length > 0) && (
        <div className="mt-2 space-y-1.5 border-t pt-2">
          {data.dependencies.direct.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">Waiting on this story directly</h4>
              <ul className="text-xs">
                {data.dependencies.direct.map((d) => (
                  <li key={d.id}>
                    {d.name}
                    {d.dueDate && <span className="text-muted-foreground"> · due {d.dueDate}</span>}
                    {d.dueBeforeBlocker && <span className="font-medium text-destructive"> · due before this story</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.dependencies.downstream.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">Further down the chain (may be affected)</h4>
              <ul className="text-xs">
                {data.dependencies.downstream.map((d) => (
                  <li key={d.id}>
                    {d.name} <span className="text-muted-foreground">· {d.distance} steps away</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Other stories are not changed automatically.</p>
        </div>
      )}
      {data && <p className="mt-2 text-xs text-muted-foreground">{data.limitations[0]}</p>}
    </section>
  );
};
