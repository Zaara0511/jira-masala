"use client";

import Link from "next/link";
import { Copy, Info, MessageCircleQuestion } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, InlineError } from "@/components/inline-state";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";

import { useGetHandover, type HandoverBriefResponse } from "../api/use-get-handover";

type OpenTask = HandoverBriefResponse["openWork"][number];

const FLAG_LABEL: Record<OpenTask["flags"][number], string> = {
  overdue: "Overdue",
  "due-soon": "Due soon",
  stalled: "Stalled",
  "waiting-review": "Waiting for review",
  "unanswered-question": "Open question",
  blocked: "Blocked",
};

const FLAG_STYLE: Partial<Record<OpenTask["flags"][number], string>> = {
  overdue: "border-destructive/30 bg-destructive/10 text-destructive",
  blocked: "border-destructive/30 bg-destructive/10 text-destructive",
  stalled: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  "due-soon": "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
};

export const HandoverBrief = ({ workspaceId, memberId, projectId }: { workspaceId: string; memberId: string; projectId?: string }) => {
  const { data, isLoading, isError, error, refetch } = useGetHandover({ workspaceId, memberId, projectId });

  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Preparing handover brief">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (isError || !data) {
    return <InlineError message={error?.message ?? "Could not prepare the handover brief"} onRetry={() => refetch()} />;
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(briefAsText(data));
      toast.success("Handover brief copied");
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  };

  const stat = (label: string, value: number, alert = false) => (
    <div className="rounded-md bg-muted/60 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-lg font-semibold tabular-nums", alert && value > 0 && "text-destructive")}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-4">
      <SectionCard
        id="handover-summary"
        title={`Handover brief: ${data.memberName}`}
        description={`Generated ${new Date(data.generatedAt).toLocaleString()} from recorded stories, comments and status changes.`}
        actions={
          <Button size="sm" variant="outline" onClick={copy}>
            <Copy className="mr-2 size-3.5" aria-hidden />
            Copy as text
          </Button>
        }
      >
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {stat("Open stories", data.counts.open)}
          {stat("Overdue", data.counts.overdue, true)}
          {stat("Due soon", data.counts.dueSoon)}
          {stat("In review", data.counts.inReview)}
          {stat("Stalled", data.counts.stalled, true)}
          {stat("Open questions", data.counts.unansweredQuestions)}
          {stat("Blocked", data.counts.blocked, true)}
          {stat("Blocking others", data.counts.blocking)}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          Current workload: <span className="font-medium text-foreground">{data.workload.workloadScore} ({data.workload.workloadLevel})</span>
        </p>
      </SectionCard>

      <SectionCard id="handover-attention" title="Needs attention" description="Overdue, due soon, stalled, waiting for review, or with an open question.">
        {data.needsAttention.length === 0 ? (
          <EmptyState title="Nothing urgent" description="No open story is overdue, due soon, stalled, in review or carrying an open question." />
        ) : (
          <TaskList tasks={data.needsAttention} workspaceId={workspaceId} />
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard id="handover-blocked-by" title="Blocked by" description="Their open stories waiting on unfinished work.">
          {data.blockedBy.length === 0 ? (
            <EmptyState title="Nothing is blocking their work" />
          ) : (
            <DependencyList items={data.blockedBy} workspaceId={workspaceId} verb="waits on" />
          )}
        </SectionCard>
        <SectionCard id="handover-waiting" title="Others waiting on them" description="Colleagues' stories that cannot finish until theirs do.">
          {data.waitingOnThem.length === 0 ? (
            <EmptyState title="No one is waiting on their work" />
          ) : (
            <DependencyList items={data.waitingOnThem} workspaceId={workspaceId} verb="blocks" />
          )}
        </SectionCard>
      </div>

      <SectionCard id="handover-questions" title="Unanswered questions" description="Questions on these stories that got no reply.">
        {data.unansweredQuestions.length === 0 ? (
          <EmptyState icon={MessageCircleQuestion} title="No open questions found" />
        ) : (
          <ul className="space-y-2">
            {data.unansweredQuestions.map((q) => (
              <li key={q.commentId} className="rounded-md border p-3 text-sm">
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{q.authorName}</span> on{" "}
                  <Link href={`/workspaces/${workspaceId}/tasks/${q.taskId}`} className="font-medium text-foreground hover:underline">
                    {q.taskName}
                  </Link>
                  , {q.daysOpen === 0 ? "today" : `${q.daysOpen} day${q.daysOpen === 1 ? "" : "s"} ago`}
                </p>
                <blockquote className="mt-1 border-l-2 pl-3">{q.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard id="handover-open" title={`All open stories (${data.openWork.length})`}>
          {data.openWork.length === 0 ? <EmptyState title="No open stories" /> : <TaskList tasks={data.openWork} workspaceId={workspaceId} />}
        </SectionCard>
        <div className="space-y-4">
          <SectionCard id="handover-discussion" title="Recent discussion" description="Last 14 days on these stories.">
            {data.recentDiscussion.length === 0 ? (
              <EmptyState title="No recent comments" />
            ) : (
              <ul className="space-y-2 text-sm">
                {data.recentDiscussion.map((d, i) => (
                  <li key={`${d.taskId}-${i}`} className="rounded-md bg-muted/50 p-2.5">
                    <p className="text-xs text-muted-foreground">
                      {d.authorName} · {d.taskName} · {new Date(d.at).toLocaleDateString()}
                    </p>
                    <p>{d.excerpt}</p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard id="handover-done" title="Finished in the last 14 days">
            {data.recentlyCompleted.length === 0 ? (
              <EmptyState title="Nothing finished recently" />
            ) : (
              <ul className="list-disc space-y-0.5 pl-5 text-sm">
                {data.recentlyCompleted.map((t) => (
                  <li key={t.id}>
                    <Link href={`/workspaces/${workspaceId}/tasks/${t.id}`} className="hover:underline">{t.name}</Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard id="handover-owners" title="Lightest current workload" description="Ranked by workload only, not skills. Decide with the team.">
            {data.candidateOwners.length === 0 ? (
              <EmptyState title="No other members" />
            ) : (
              <ul className="space-y-1 text-sm">
                {data.candidateOwners.map((c) => (
                  <li key={c.memberId} className="flex justify-between gap-2">
                    <span>{c.memberName}</span>
                    <span className="tabular-nums text-muted-foreground">{c.workloadScore} ({c.workloadLevel})</span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      <ul className="space-y-1 text-xs text-muted-foreground">
        {data.limitations.map((note) => (
          <li key={note} className="flex gap-1.5">
            <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
            <span>{note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const TaskList = ({ tasks, workspaceId }: { tasks: OpenTask[]; workspaceId: string }) => (
  <ul className="divide-y rounded-md border">
    {tasks.map((task) => (
      <li key={task.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
        <Link href={`/workspaces/${workspaceId}/tasks/${task.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
          {task.name}
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{snakeCaseToTitleCase(task.status)}</span>
          {task.dueDate && <span className="tabular-nums">· due {task.dueDate}</span>}
          {task.flags.map((flag) => (
            <span key={flag} className={cn("rounded border px-1.5 py-0.5 font-medium", FLAG_STYLE[flag] ?? "border-border bg-muted")}>
              {FLAG_LABEL[flag]}
            </span>
          ))}
        </div>
      </li>
    ))}
  </ul>
);

const DependencyList = ({ items, workspaceId, verb }: { items: HandoverBriefResponse["blockedBy"]; workspaceId: string; verb: string }) => (
  <ul className="divide-y rounded-md border text-sm">
    {items.map((d) => (
      <li key={`${d.storyId}-${d.otherId}`} className="px-3 py-2">
        <Link href={`/workspaces/${workspaceId}/tasks/${d.storyId}`} className="font-medium hover:underline">{d.storyName}</Link>{" "}
        <span className="text-muted-foreground">{verb}</span>{" "}
        <Link href={`/workspaces/${workspaceId}/tasks/${d.otherId}`} className="font-medium hover:underline">{d.otherName}</Link>
        <span className="text-xs text-muted-foreground"> · {d.otherOwner} · {snakeCaseToTitleCase(d.otherStatus)}</span>
      </li>
    ))}
  </ul>
);

/** Plain-text version for pasting into chat or a doc. */
export function briefAsText(brief: HandoverBriefResponse): string {
  const lines = [
    `Handover brief: ${brief.memberName} (${brief.today})`,
    `Open ${brief.counts.open} · overdue ${brief.counts.overdue} · due soon ${brief.counts.dueSoon} · in review ${brief.counts.inReview} · stalled ${brief.counts.stalled} · open questions ${brief.counts.unansweredQuestions}`,
    "",
    "Needs attention:",
    ...(brief.needsAttention.length
      ? brief.needsAttention.map((t) => `- ${t.name} [${snakeCaseToTitleCase(t.status)}${t.dueDate ? `, due ${t.dueDate}` : ""}] ${t.flags.map((f) => FLAG_LABEL[f]).join(", ")}`)
      : ["- nothing urgent"]),
    "",
    "Blocked by:",
    ...(brief.blockedBy.length ? brief.blockedBy.map((d) => `- ${d.storyName} waits on ${d.otherName} (${d.otherOwner})`) : ["- nothing"]),
    "",
    "Others waiting on them:",
    ...(brief.waitingOnThem.length ? brief.waitingOnThem.map((d) => `- ${d.otherName} (${d.otherOwner}) waits on ${d.storyName}`) : ["- no one"]),
    "",
    "Unanswered questions:",
    ...(brief.unansweredQuestions.length ? brief.unansweredQuestions.map((q) => `- ${q.taskName}: "${q.excerpt}" (${q.authorName})`) : ["- none found"]),
    "",
    "All open stories:",
    ...(brief.openWork.length ? brief.openWork.map((t) => `- ${t.name} [${snakeCaseToTitleCase(t.status)}${t.dueDate ? `, due ${t.dueDate}` : ""}]`) : ["- none"]),
  ];
  return lines.join("\n");
}
