"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CheckCircle2, Info, Loader2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useChangeImpact, type ProposedChanges } from "@/features/insights/api/use-change-impact";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetTask } from "@/features/tasks/api/use-get-task";
import { useUpdateTask } from "@/features/tasks/api/use-update-task";
import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { PRIORITY_LABEL, priorityOf } from "@/lib/story-scales";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { toDateKey } from "@/lib/dates";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";

import { getProposal, markCreated } from "../lib/proposal-store";

export interface TaskUpdateProposal {
  taskId: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Estimate in points. */
  estimate?: number;
  assigneeId?: string;
  dueDate?: string;
  reason?: string;
}

/**
 * Review card for an AI-proposed change to an existing story. Nothing is
 * written until the user clicks Apply; the saved story is then compared with
 * what was approved, so the card only says "Applied" when it really was.
 */
export const TaskUpdatePreview = ({ proposal, proposalId }: { proposal: TaskUpdateProposal; proposalId: string }) => {
  const workspaceId = useWorkspaceId();
  const { data: task, isLoading, isError } = useGetTask({ taskId: proposal.taskId });
  const { data: members } = useGetMembers({ workspaceId });
  const { mutate: updateTask, isPending } = useUpdateTask();
  const [state, setState] = useState<"review" | "applied" | "dismissed" | "mismatch">(() =>
    getProposal(proposalId).done ? "applied" : "review",
  );

  const changes: ProposedChanges = {
    ...(proposal.status ? { status: proposal.status } : {}),
    ...(proposal.estimate ? { weight: proposal.estimate } : {}),
    ...(proposal.assigneeId ? { assigneeId: proposal.assigneeId } : {}),
    ...(proposal.dueDate ? { dueDate: proposal.dueDate } : {}),
  };
  const impact = useChangeImpact(task && task.workspaceId === workspaceId && state === "review" ? proposal.taskId : undefined, changes);

  const memberName = (id?: string) => members?.documents.find((m) => m.$id === id)?.name ?? "Unknown member";

  if (isLoading) {
    return (
      <Card className="w-full">
        <CardContent className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading the story…
        </CardContent>
      </Card>
    );
  }
  if (isError || !task || task.workspaceId !== workspaceId) {
    return (
      <Card className="w-full border-destructive/30">
        <CardContent className="p-4 text-sm text-destructive">The assistant referred to a story that could not be found in this workspace. Nothing was changed.</CardContent>
      </Card>
    );
  }

  const rows: Array<{ label: string; from: string; to: string }> = [];
  if (proposal.status && proposal.status !== task.status) rows.push({ label: "Status", from: snakeCaseToTitleCase(task.status), to: snakeCaseToTitleCase(proposal.status) });
  if (proposal.priority && proposal.priority !== priorityOf(task)) rows.push({ label: "Priority", from: PRIORITY_LABEL[priorityOf(task)], to: PRIORITY_LABEL[proposal.priority] });
  if (proposal.estimate && proposal.estimate !== task.weight) rows.push({ label: "Estimate", from: task.weight ? `${task.weight} pts` : "—", to: `${proposal.estimate} pts` });
  if (proposal.assigneeId && proposal.assigneeId !== task.assigneeId) rows.push({ label: "Assignee", from: task.assignee?.name ?? "Former member", to: memberName(proposal.assigneeId) });
  const currentDue = toDateKey(task.dueDate);
  const proposedDue = toDateKey(proposal.dueDate);
  if (proposedDue && proposedDue !== currentDue) rows.push({ label: "Due date", from: currentDue ?? "—", to: proposedDue });

  const apply = () => {
    updateTask(
      {
        param: { taskId: task.$id },
        json: {
          ...(proposal.status ? { status: proposal.status } : {}),
          ...(proposal.estimate ? { weight: proposal.estimate } : {}),
          ...(proposal.priority ? { priority: proposal.priority } : {}),
          ...(proposal.assigneeId ? { assigneeId: proposal.assigneeId } : {}),
          ...(proposedDue ? { dueDate: proposedDue } : {}),
          // Refuse to overwrite a change made after this card was shown.
          expectedUpdatedAt: task.$updatedAt,
        },
      },
      {
        onSuccess: ({ data }) => {
          const ok =
            (!proposal.status || data.status === proposal.status) &&
            (!proposal.assigneeId || data.assigneeId === proposal.assigneeId) &&
            (!proposal.estimate || data.weight === proposal.estimate) &&
            (!proposal.priority || priorityOf(data) === proposal.priority) &&
            (!proposedDue || toDateKey(data.dueDate) === proposedDue);
          if (ok) markCreated(proposalId, data.$id, true);
          setState(ok ? "applied" : "mismatch");
        },
      },
    );
  };

  return (
    <Card className="w-full">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm">Proposed change to “{task.name}”</CardTitle>
        {proposal.reason && <p className="text-xs text-muted-foreground">{proposal.reason}</p>}
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 text-sm">
        {rows.length === 0 ? (
          <p className="text-muted-foreground">The story already has these values. There is nothing to change.</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">Current and proposed values</caption>
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 font-medium">Field</th>
                <th scope="col" className="py-1 font-medium">Now</th>
                <th scope="col" className="py-1 font-medium"><span className="sr-only">changes to</span></th>
                <th scope="col" className="py-1 font-medium">Proposed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t">
                  <th scope="row" className="py-1.5 font-medium">{r.label}</th>
                  <td className="py-1.5 text-muted-foreground">{r.from}</td>
                  <td className="py-1.5"><ArrowRight className="size-3.5 text-muted-foreground" aria-hidden /></td>
                  <td className="py-1.5 font-medium">{r.to}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {state === "review" && rows.length > 0 && (
          <div className={cn("rounded-md border p-2.5", impact.data?.level === "warning" ? "border-destructive/40 bg-destructive/5" : "bg-muted/40")}>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium">
              {impact.data?.level === "warning" ? <TriangleAlert className="size-3.5 text-destructive" aria-hidden /> : <Info className="size-3.5" aria-hidden />}
              Impact
            </p>
            {impact.isLoading ? (
              <p className="text-xs text-muted-foreground">Working out the effect…</p>
            ) : impact.isError || !impact.data ? (
              <p className="text-xs text-muted-foreground">Impact preview unavailable.</p>
            ) : impact.data.notes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No measurable effect on workload or the deadline.</p>
            ) : (
              <ul className="space-y-0.5 text-xs">
                {impact.data.notes.map((n) => (
                  <li key={n.message}>
                    {n.message} <span className="text-muted-foreground">({n.certainty})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {state === "applied" && (
          <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400" role="status">
            <CheckCircle2 className="size-4" aria-hidden /> Applied and verified.{" "}
            <Link className="underline" href={`/workspaces/${workspaceId}/tasks/${task.$id}`}>Open story</Link>
          </p>
        )}
        {state === "mismatch" && (
          <p className="text-destructive" role="alert">The save finished but the story does not match the proposal. Please check it.</p>
        )}
        {state === "dismissed" && <p className="text-muted-foreground" role="status">Dismissed. Nothing was changed.</p>}
      </CardContent>
      {state === "review" && rows.length > 0 && (
        <CardFooter className="flex justify-end gap-2 p-4 pt-0">
          <Button size="sm" variant="ghost" onClick={() => setState("dismissed")} disabled={isPending}>
            Dismiss
          </Button>
          <Button size="sm" onClick={apply} disabled={isPending}>
            {isPending && <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden />}
            Apply change
          </Button>
        </CardFooter>
      )}
    </Card>
  );
};
