import { ChevronsUp, ChevronUp, Equal, ChevronDown, Minus } from "lucide-react";

import { cn } from "@/lib/utils";
import { hasEstimate, PRIORITY_LABEL, priorityOf } from "@/lib/story-scales";

import { TaskPriority } from "../types";

/**
 * Estimate in points. Any stored value is shown as-is (e.g. a legacy 4 is
 * "4 pts"), so no historical value is hidden or reinterpreted.
 */
export const TaskEstimateBadge = ({
  weight,
  className,
  showEmpty = true,
}: {
  weight?: number | null;
  className?: string;
  showEmpty?: boolean;
}) => {
  if (!hasEstimate({ weight })) {
    if (!showEmpty) return null;
    return (
      <span className={cn("inline-flex items-center rounded-md border border-dashed px-2 py-0.5 text-xs font-medium text-muted-foreground select-none", className)}>
        No estimate
      </span>
    );
  }
  return (
    <span
      className={cn("inline-flex items-center rounded-md border bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground select-none", className)}
      title={`Estimate: ${weight} point${weight === 1 ? "" : "s"}`}
    >
      {weight} pt{weight === 1 ? "" : "s"}
    </span>
  );
};

const PRIORITY_STYLE: Record<TaskPriority, { icon: typeof ChevronUp; className: string }> = {
  [TaskPriority.URGENT]: { icon: ChevronsUp, className: "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" },
  [TaskPriority.HIGH]: { icon: ChevronUp, className: "border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300" },
  [TaskPriority.MEDIUM]: { icon: Equal, className: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300" },
  [TaskPriority.LOW]: { icon: ChevronDown, className: "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300" },
  [TaskPriority.NONE]: { icon: Minus, className: "border-dashed text-muted-foreground" },
};

/** Priority with an icon and a word, never colour alone. */
export const TaskPriorityBadge = ({
  priority,
  className,
  showNone = false,
}: {
  priority?: string | null;
  className?: string;
  showNone?: boolean;
}) => {
  const value = priorityOf({ priority });
  if (value === TaskPriority.NONE && !showNone) return null;
  const { icon: Icon, className: style } = PRIORITY_STYLE[value];
  return (
    <span data-priority={value} className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold select-none", style, className)}>
      <Icon className="size-3.5" aria-hidden />
      {PRIORITY_LABEL[value]}
      <span className="sr-only"> priority</span>
    </span>
  );
};
