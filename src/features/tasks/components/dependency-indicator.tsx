import { Lock, Link2 } from "lucide-react";

import { cn } from "@/lib/utils";

import type { PopulatedTask } from "../types";

/**
 * Compact dependency status for lists and cards: "Blocked" when an
 * unfinished story blocks this one, "Blocks N" when unfinished work waits
 * on it. Renders nothing when there are no dependencies.
 */
export const DependencyIndicator = ({ task, className }: { task: PopulatedTask; className?: string }) => {
  const deps = task.dependencies;
  if (!deps || (deps.openBlockers === 0 && deps.blocking === 0)) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      {deps.openBlockers > 0 && (
        <span
          className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive"
          title={`Blocked by ${deps.openBlockers} unfinished stor${deps.openBlockers === 1 ? "y" : "ies"}`}
        >
          <Lock className="size-3" aria-hidden />
          Blocked
          <span className="sr-only"> by {deps.openBlockers} unfinished stor{deps.openBlockers === 1 ? "y" : "ies"}</span>
        </span>
      )}
      {deps.blocking > 0 && (
        <span
          className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground"
          title={`${deps.blocking} unfinished stor${deps.blocking === 1 ? "y waits" : "ies wait"} on this`}
        >
          <Link2 className="size-3" aria-hidden />
          Blocks {deps.blocking}
        </span>
      )}
    </span>
  );
};
