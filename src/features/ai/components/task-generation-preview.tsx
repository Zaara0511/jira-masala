"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, CheckSquare, Loader2 } from "lucide-react";

import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCreateTask } from "@/features/tasks/api/use-create-task";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { TaskEstimateBadge, TaskPriorityBadge } from "@/features/tasks/components/story-badges";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { MemberAvatar } from "@/features/members/components/member-avatar";
import { dateKeyToLocalDate, localDateToKey, toDateKey } from "@/lib/dates";
import { snakeCaseToTitleCase } from "@/lib/utils";

import { getProposal, markCreated, requestIdFor } from "../lib/proposal-store";

export interface TaskProposal {
  title: string;
  description: string;
  projectId: string;
  projectName?: string;
  dueDate?: string;
  status?: TaskStatus;
  assigneeId?: string;
  assigneeName?: string;
  /** Estimate in points. */
  estimate?: number;
  priority?: TaskPriority;
  acceptanceCriteria: string[];
  subtasks: { title: string; description?: string; estimate?: number }[];
}

interface Props {
  proposal: TaskProposal;
  /** The AI tool call ID: identifies this proposal across re-renders. */
  proposalId: string;
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <span className="font-semibold block mb-1">{label}</span>
    {children}
  </div>
);

export const TaskGenerationPreview = ({ proposal, proposalId }: Props) => {
  const workspaceId = useWorkspaceId();
  const { mutate: createTask, isPending } = useCreateTask();
  const { data: members } = useGetMembers({ workspaceId });
  const { data: projects } = useGetProjects({ workspaceId });

  const [record, setRecord] = useState(() => getProposal(proposalId));

  // BUG-06: start from what the user asked for instead of hard-coded values.
  const memberIds = new Set(members?.documents.map((m: { $id: string }) => m.$id) ?? []);
  const [assigneeOverride, setAssigneeOverride] = useState<string | null>(null);
  const assigneeId =
    assigneeOverride ?? (proposal.assigneeId && memberIds.has(proposal.assigneeId) ? proposal.assigneeId : "");

  const [status, setStatus] = useState<TaskStatus>(
    proposal.status && Object.values(TaskStatus).includes(proposal.status) ? proposal.status : TaskStatus.BACKLOG,
  );

  const proposedKey = toDateKey(proposal.dueDate);
  const [dueDate, setDueDate] = useState<Date | undefined>(
    proposedKey ? dateKeyToLocalDate(proposedKey) : undefined,
  );

  const project = projects?.documents.find((p: { $id: string }) => p.$id === proposal.projectId);
  const projectName = project?.name ?? proposal.projectName;
  const projectValid = !!project;

  const createdTaskId = record.createdTaskIds[0];
  const canCreate = !record.done && !isPending && !!assigneeId && !!dueDate && projectValid;

  const handleCreate = () => {
    if (!canCreate || !dueDate) return;

    createTask(
      {
        json: {
          name: proposal.title,
          description:
            proposal.description +
            (proposal.acceptanceCriteria?.length
              ? "\n\nAcceptance Criteria:\n" + proposal.acceptanceCriteria.map((c) => "- " + c).join("\n")
              : ""),
          projectId: proposal.projectId,
          workspaceId,
          status,
          dueDate: localDateToKey(dueDate),
          weight: proposal.estimate,
          ...(proposal.priority ? { priority: proposal.priority } : {}),
          assigneeId,
          // BUG-05: the same key for every attempt, so the server can never
          // create this story twice.
          requestId: requestIdFor(proposalId, 0),
        },
      },
      {
        onSuccess: ({ data }) => {
          setRecord(markCreated(proposalId, data.$id, true));
        },
      },
    );
  };

  if (record.done) {
    return (
      <Card className="w-full min-w-0 bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 shadow-sm">
        <CardContent className="p-3 text-xs text-green-800 dark:text-green-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">
            Story <strong>{proposal.title}</strong> created.
          </span>
          {createdTaskId && (
            <Link
              href={`/workspaces/${workspaceId}/tasks/${createdTaskId}`}
              className="ml-auto shrink-0 font-medium underline"
            >
              View story
            </Link>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full min-w-0 bg-card border shadow-sm">
      <CardHeader className="p-3 pb-2 border-b">
        <CardTitle className="text-sm flex items-center gap-2">AI Generated Story</CardTitle>
      </CardHeader>
      <CardContent className="p-3 text-xs flex flex-col gap-3 text-slate-800 dark:text-slate-200">
        <Field label="Title">
          <p className="break-words">{proposal.title}</p>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Project">
            <p className={projectValid ? "truncate" : "text-destructive"} title={projectName}>
              {projectName ?? "Unknown project"}
            </p>
          </Field>
          <Field label="Priority / Estimate">
            <div className="flex flex-wrap items-center gap-1.5">
              <TaskPriorityBadge priority={proposal.priority} showNone />
              <TaskEstimateBadge weight={proposal.estimate} />
            </div>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <Select value={status} onValueChange={(v) => setStatus(v as TaskStatus)} disabled={isPending}>
              <SelectTrigger className="h-8 text-xs" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(TaskStatus).map((s) => (
                  <SelectItem key={s} value={s}>
                    {snakeCaseToTitleCase(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Due date">
            <DatePicker
              value={dueDate}
              onChange={setDueDate}
              className="h-8 text-xs px-2"
              placeholder="Pick a date"
            />
          </Field>
        </div>

        <Field label="Assign to">
          <Select value={assigneeId} onValueChange={setAssigneeOverride} disabled={isPending}>
            <SelectTrigger className="h-8 text-xs" aria-label="Assignee">
              <SelectValue placeholder="Select an assignee" />
            </SelectTrigger>
            <SelectContent>
              {members?.documents.map((member: { $id: string; name: string }) => (
                <SelectItem key={member.$id} value={member.$id}>
                  <div className="flex items-center gap-x-2">
                    <MemberAvatar className="size-5" name={member.name} />
                    {member.name}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {proposal.acceptanceCriteria?.length > 0 && (
          <Field label="Acceptance Criteria">
            <ul className="list-disc pl-4 opacity-80 break-words">
              {proposal.acceptanceCriteria.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </Field>
        )}
        {proposal.subtasks?.length > 0 && (
          <span className="font-semibold flex items-center gap-1">
            <CheckSquare className="w-3 h-3" /> Suggested Subtasks: {proposal.subtasks.length}
          </span>
        )}
      </CardContent>
      <CardFooter className="p-2 border-t flex flex-wrap items-center justify-end gap-2">
        {!canCreate && !isPending && (
          <span className="mr-auto text-[11px] text-muted-foreground">
            {!projectValid ? "Project not found" : !assigneeId ? "Pick an assignee" : !dueDate ? "Pick a due date" : null}
          </span>
        )}
        <Button size="sm" onClick={handleCreate} disabled={!canCreate}>
          {isPending ? (
            <>
              <Loader2 className="h-3 w-3 mr-1 animate-spin" /> Creating…
            </>
          ) : (
            "Create Story"
          )}
        </Button>
      </CardFooter>
    </Card>
  );
};
