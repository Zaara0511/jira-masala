import { AlertTriangle, CircleCheck, Lock } from "lucide-react";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleDotIcon,
  CircleIcon,
} from "lucide-react";

import type { Bottleneck } from "@/features/insights/lib/bottlenecks";
import { TaskStatus } from "@/features/tasks/types";
import type { TodayPlan } from "@/lib/today-plan";
import { cn } from "@/lib/utils";

import { COLUMN_LABEL } from "../lib/demo-store";
import { projectName, type DemoStory } from "../lib/demo-data";

/**
 * Pieces shared by the static preview (server-rendered, no JavaScript) and
 * the live demo, so the page does not jump when the demo takes over.
 */

const STATUS_ICON: Record<TaskStatus, React.ReactNode> = {
  [TaskStatus.BACKLOG]: <CircleDashedIcon className="size-[18px] text-pink-400" aria-hidden />,
  [TaskStatus.TODO]: <CircleIcon className="size-[18px] text-red-400" aria-hidden />,
  [TaskStatus.IN_PROGRESS]: <CircleDotDashedIcon className="size-[18px] text-yellow-400" aria-hidden />,
  [TaskStatus.IN_REVIEW]: <CircleDotIcon className="size-[18px] text-blue-400" aria-hidden />,
  [TaskStatus.DONE]: <CircleCheckIcon className="size-[18px] text-emerald-400" aria-hidden />,
};

/** The same header as the real board's columns (icon, name, count). */
export function DemoColumnHeader({ status, count }: { status: TaskStatus; count: number }) {
  return (
    <div className="flex items-center gap-x-2 px-2 py-1.5" data-kanban-header={status}>
      <span data-status-icon={status} className="contents">
        {STATUS_ICON[status]}
      </span>
      <h3 className="text-sm font-medium">{COLUMN_LABEL[status]}</h3>
      <div data-count className="flex size-5 items-center justify-center rounded-md bg-neutral-200 text-xs font-medium text-neutral-700">
        {count}
        <span className="sr-only"> {count === 1 ? "story" : "stories"}</span>
      </div>
    </div>
  );
}

/** The board's outer layout: five columns that scroll sideways on small screens. */
export function DemoBoardFrame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative -mx-1 flex snap-x overflow-x-auto pb-2", className)} data-demo-board>
      {children}
    </div>
  );
}

export const COLUMN_CLASS = "mx-1 w-[78vw] max-w-[260px] shrink-0 snap-start rounded-md bg-muted p-1.5 sm:w-auto sm:min-w-[156px] sm:max-w-none sm:flex-1";

/** "Best next story", laid out like Home's Today section. */
export function BestNextPanel({ plan, story }: { plan: TodayPlan; story: DemoStory | null }) {
  const { week, bestReason, alsoPending, blocked } = plan;
  return (
    <section aria-labelledby="demo-best-title" className="rounded-lg border bg-card p-4 text-card-foreground" data-demo-best>
      <h3 id="demo-best-title" className="text-sm font-semibold">
        Home: Asha&apos;s best next story
      </h3>
      {week.total > 0 && (
        <div className="mt-2">
          <p className="text-xs text-muted-foreground" id="demo-week-label">
            {week.done} of {week.total} due this week done
          </p>
          <div
            role="progressbar"
            aria-labelledby="demo-week-label"
            aria-valuemin={0}
            aria-valuemax={week.total}
            aria-valuenow={week.done}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${(week.done / week.total) * 100}%` }} />
          </div>
        </div>
      )}
      {story ? (
        <div className="mt-3 rounded-lg border bg-background p-3" data-best-next>
          <p className="line-clamp-2 font-semibold [overflow-wrap:anywhere]" data-best-name title={story.name}>
            {story.name}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{projectName(story.projectId)}</p>
          <p className="mt-2 text-sm font-medium" data-best-reason>
            {bestReason}
          </p>
        </div>
      ) : blocked.length > 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm">
          <Lock className="size-4 shrink-0" aria-hidden />
          Everything left is waiting on other stories.
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" data-best-empty>
          Nothing left for Asha. Press Reset to start again.
        </p>
      )}
      {story && alsoPending.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted-foreground">Also pending</p>
          <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
            {alsoPending.map((s) => (
              <li key={s.$id} className="truncate" title={s.name}>
                {s.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The top findings of the app's risk and bottleneck checks, run on the demo board. */
export function RisksPanel({ risks }: { risks: Bottleneck[] }) {
  const top = risks.slice(0, 2);
  return (
    <section aria-labelledby="demo-risks-title" className="rounded-lg border bg-card p-4 text-card-foreground" data-demo-risks>
      <h3 id="demo-risks-title" className="text-sm font-semibold">
        Risks and bottlenecks
      </h3>
      {top.length === 0 ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-hidden />
          No risks found on this board.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {top.map((r) => (
            <li key={`${r.kind}-${r.title}`} className="flex items-start gap-2 text-sm">
              <AlertTriangle
                className={cn("mt-0.5 size-4 shrink-0", r.severity === "HIGH" ? "text-red-600" : r.severity === "MEDIUM" ? "text-amber-600" : "text-muted-foreground")}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="sr-only">{r.severity.toLowerCase()} risk: </span>
                {r.title}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The "nothing is saved" label, shown on the preview and the live demo. */
export function DemoBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-foreground/40 bg-background px-2.5 py-1 text-xs font-semibold" data-demo-label>
      <span className="size-1.5 rounded-full bg-[hsl(var(--chart-1))]" aria-hidden />
      Demo: nothing is saved
    </span>
  );
}
