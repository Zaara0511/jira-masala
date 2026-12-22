"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, CircleCheck, Info, Lightbulb, TriangleAlert } from "lucide-react";

import { SectionCard } from "@/components/section-card";
import { EmptyState, InlineError } from "@/components/inline-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";

import { useGetBottlenecks, type BottleneckReportResponse } from "../api/use-get-bottlenecks";

type Finding = BottleneckReportResponse["bottlenecks"][number];

const SEVERITY_STYLE: Record<Finding["severity"], { label: string; className: string }> = {
  HIGH: { label: "High", className: "bg-destructive/10 text-destructive border-destructive/30" },
  MEDIUM: { label: "Medium", className: "bg-amber-500/10 text-amber-800 border-amber-500/30 dark:text-amber-300" },
  LOW: { label: "Low", className: "bg-muted text-muted-foreground border-border" },
};

interface BottleneckPanelProps {
  workspaceId: string;
  projectId?: string;
  /** Show only the top N findings (expandable). */
  limit?: number;
  /** Hide the status counts when the page already shows them (project page). */
  showSnapshot?: boolean;
}

export const BottleneckPanel = ({ workspaceId, projectId, limit = 3, showSnapshot = true }: BottleneckPanelProps) => {
  const { data, isLoading, isError, error, refetch } = useGetBottlenecks({ workspaceId, projectId });
  const [showAll, setShowAll] = useState(false);

  return (
    <SectionCard
      id={`bottlenecks-${projectId ?? "workspace"}`}
      title="Risks and bottlenecks"
      description="Where work is waiting, based on status, due dates, recorded status changes and “blocked by” links."
    >
      {isLoading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Analysing bottlenecks">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : isError || !data ? (
        <InlineError message={error?.message ?? "Could not analyse bottlenecks"} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-3">
          {showSnapshot && <Snapshot report={data} />}
          {data.bottlenecks.length === 0 ? (
            <EmptyState icon={CircleCheck} title={data.headline} description="Checked: review queue, stalled work, overdue and open-work concentration, due-but-not-started stories and unowned stories." />
          ) : (
            <>
              <p className="text-sm font-medium">{data.headline}</p>
              <ol className="space-y-2">
                {(showAll ? data.bottlenecks : data.bottlenecks.slice(0, limit)).map((finding, index) => (
                  <li key={`${finding.kind}-${index}`}>
                    <FindingCard finding={finding} workspaceId={workspaceId} defaultOpen={index === 0} />
                  </li>
                ))}
              </ol>
              {data.bottlenecks.length > limit && (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  {showAll ? "Show fewer" : `Show all ${data.bottlenecks.length} findings`}
                </button>
              )}
            </>
          )}
          <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
            {data.limitations.map((note) => (
              <li key={note} className="flex gap-1.5">
                <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SectionCard>
  );
};

const Snapshot = ({ report }: { report: BottleneckReportResponse }) => {
  const items = [
    { label: "Open", value: report.snapshot.open },
    { label: "In progress", value: report.snapshot.byStatus.IN_PROGRESS },
    { label: "In review", value: report.snapshot.byStatus.IN_REVIEW },
    { label: "Overdue", value: report.snapshot.overdue, alert: report.snapshot.overdue > 0 },
    {
      label: "Oldest review wait",
      value: report.snapshot.oldestReviewWaitDays === null ? "—" : `${report.snapshot.oldestReviewWaitDays}d`,
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="rounded-md bg-muted/60 px-3 py-2">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className={cn("text-lg font-semibold tabular-nums", item.alert && "text-destructive")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
};

const FindingCard = ({ finding, workspaceId, defaultOpen }: { finding: Finding; workspaceId: string; defaultOpen: boolean }) => {
  const severity = SEVERITY_STYLE[finding.severity];
  return (
    <details className="group rounded-md border bg-background" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-start gap-2 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md [&::-webkit-details-marker]:hidden">
        <TriangleAlert className={cn("mt-0.5 size-4 shrink-0", finding.severity === "HIGH" ? "text-destructive" : "text-muted-foreground")} aria-hidden />
        <span className="min-w-0 flex-1 text-sm font-medium">{finding.title}</span>
        <span data-severity={finding.severity} className={cn("shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold", severity.className)}>
          {severity.label}
          <span className="sr-only"> severity</span>
        </span>
        <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t px-3 pb-3 pt-2 text-sm">
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Evidence</h4>
          <ul className="list-disc space-y-0.5 pl-5">
            {finding.evidence.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
        {finding.tasks.length > 0 && (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stories ({finding.tasks.length})</h4>
            <ul className="divide-y rounded-md border">
              {finding.tasks.slice(0, 8).map((task) => (
                <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2.5 py-1.5">
                  <Link
                    href={`/workspaces/${workspaceId}/tasks/${task.id}`}
                    className="min-w-[8rem] flex-1 truncate font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm" title={task.name}
                  >
                    {task.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">{snakeCaseToTitleCase(task.status)}</span>
                  <span className="text-xs text-muted-foreground">{task.assigneeName}</span>
                  {task.daysInStatus !== null && (
                    <span className="text-xs tabular-nums text-muted-foreground" title={task.timeSource === "updated" ? "Approximate: based on the last update" : "From recorded status changes"}>
                      {task.daysInStatus}d in status{task.timeSource === "updated" ? "*" : ""}
                    </span>
                  )}
                  {task.dueDate && <span className="text-xs tabular-nums text-muted-foreground">due {task.dueDate}</span>}
                </li>
              ))}
            </ul>
            {finding.tasks.length > 8 && <p className="mt-1 text-xs text-muted-foreground">and {finding.tasks.length - 8} more</p>}
          </div>
        )}
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">Likely effect: </span>
          {finding.consequence}
        </p>
        <p className="flex gap-1.5">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            <span className="font-medium">Suggested action: </span>
            {finding.suggestedAction}
          </span>
        </p>
        {finding.confidence === "approximate" && (
          <p className="text-xs text-muted-foreground">* Some durations are approximate: those stories have no recorded entry into their current status.</p>
        )}
      </div>
    </details>
  );
};
