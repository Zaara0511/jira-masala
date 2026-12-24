"use client";

import Link from "next/link";
import { ArrowDown, CheckCircle2, CircleDashed, Lock, Unlock, X } from "lucide-react";

import { EmptyState, InlineError } from "@/components/inline-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";

import { useCreateDependency, useDeleteDependency, useGetStoryDependencies } from "../api/use-dependencies";
import type { RelatedStory } from "../types";
import { StoryPicker } from "./story-picker";

interface StoryDependenciesProps {
  taskId: string;
  taskName: string;
  workspaceId: string;
  projectId: string;
  /** Hide the heading (e.g. when embedded in a dialog that has its own). */
  compact?: boolean;
  /** Show links without add/remove controls (no story.dependencies.manage). */
  readOnly?: boolean;
}

/**
 * Dependencies of one story, drawn as a top-to-bottom flow:
 *   [blockers]  ↓  this story  ↓  [stories waiting on it]
 * Finished stories are muted with a check; unfinished blockers are what
 * make this story "Blocked".
 */
export const StoryDependencies = ({ taskId, taskName, workspaceId, projectId, compact, readOnly = false }: StoryDependenciesProps) => {
  const { data, isLoading, isError, error, refetch } = useGetStoryDependencies(taskId);
  const { mutate: create, isPending: isCreating } = useCreateDependency();
  const { mutate: remove, isPending: isRemoving } = useDeleteDependency();

  const linked = [taskId, ...(data?.blockedBy.map((s) => s.id) ?? []), ...(data?.blocks.map((s) => s.id) ?? [])];
  const visibleOpen = data?.blockedBy.filter((s) => !s.done).length ?? 0;
  // Blockers in private projects the caller cannot see are not listed, but
  // they still block: the count comes from the server.
  const hiddenOpen = (data as { hiddenOpenBlockers?: number } | undefined)?.hiddenOpenBlockers ?? 0;
  const openCount = visibleOpen + hiddenOpen;

  return (
    <section aria-labelledby={`deps-${taskId}`} className={cn(!compact && "rounded-lg border p-4")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id={`deps-${taskId}`} className={cn("font-semibold", compact ? "text-sm" : "text-lg")}>
          Dependencies
        </h2>
        {data && (
          <p
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium",
              openCount ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
            )}
            role="status"
          >
            {openCount ? <Lock className="size-3.5" aria-hidden /> : <Unlock className="size-3.5" aria-hidden />}
            {openCount
              ? `Blocked: waiting on ${openCount} unfinished stor${openCount === 1 ? "y" : "ies"}${hiddenOpen ? ` (${hiddenOpen} in a project you cannot see)` : ""}`
              : data.blockedBy.length
                ? "Not blocked: every blocker is finished"
                : "Not blocked"}
          </p>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading dependencies">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : isError || !data ? (
        <InlineError message={error?.message ?? "Could not load dependencies"} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-2">
          <Group
            title="Blocked by"
            hint="Must be finished before this story"
            stories={data.blockedBy}
            workspaceId={workspaceId}
            projectId={projectId}
            onRemove={(s) => remove({ dependencyId: s.dependencyId })}
            removing={isRemoving}
            removeLabel={(s) => `Remove: ${taskName} no longer waits on ${s.name}`}
            readOnly={readOnly}
            action={
              readOnly ? null : <StoryPicker
                workspaceId={workspaceId}
                exclude={linked}
                label="Add blocker"
                disabled={isCreating}
                onPick={(s) => create({ json: { blockerId: s.id, blockedId: taskId } })}
              />
            }
          />

          <div className="flex flex-col items-center py-0.5" aria-hidden>
            <ArrowDown className="size-4 text-muted-foreground" />
          </div>
          <div className={cn("rounded-md border-2 px-3 py-2 text-sm font-medium", openCount ? "border-destructive/40" : "border-primary/40")}>
            {taskName} <span className="text-xs font-normal text-muted-foreground">(this story)</span>
          </div>
          <div className="flex flex-col items-center py-0.5" aria-hidden>
            <ArrowDown className="size-4 text-muted-foreground" />
          </div>

          <Group
            title="Blocking"
            hint="Waiting on this story"
            stories={data.blocks}
            workspaceId={workspaceId}
            projectId={projectId}
            onRemove={(s) => remove({ dependencyId: s.dependencyId })}
            removing={isRemoving}
            removeLabel={(s) => `Remove: ${s.name} no longer waits on ${taskName}`}
            readOnly={readOnly}
            action={
              readOnly ? null : <StoryPicker
                workspaceId={workspaceId}
                exclude={linked}
                label="Add story it blocks"
                disabled={isCreating}
                onPick={(s) => create({ json: { blockerId: taskId, blockedId: s.id } })}
              />
            }
          />
        </div>
      )}
    </section>
  );
};

function Group({
  title,
  hint,
  stories,
  workspaceId,
  projectId,
  onRemove,
  removing,
  removeLabel,
  action,
  readOnly,
}: {
  title: string;
  hint: string;
  stories: RelatedStory[];
  workspaceId: string;
  projectId: string;
  onRemove: (s: RelatedStory) => void;
  removing: boolean;
  removeLabel: (s: RelatedStory) => string;
  action: React.ReactNode;
  readOnly: boolean;
}) {
  return (
    <div className="rounded-md bg-muted/40 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">{title} <span className="text-muted-foreground">({stories.length})</span></h3>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
        {action}
      </div>
      {stories.length === 0 ? (
        <EmptyState title="None" className="border-0 p-2" icon={CircleDashed} />
      ) : (
        <ul className="divide-y rounded-md border bg-background">
          {stories.map((s) => (
            <li key={s.dependencyId} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-2">
              {s.done ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Finished" />
              ) : (
                <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label="Not finished" />
              )}
              <Link
                href={`/workspaces/${workspaceId}/tasks/${s.id}`}
                className={cn("min-w-0 flex-1 truncate text-sm font-medium hover:underline", s.done && "text-muted-foreground line-through decoration-muted-foreground/50")}
              >
                {s.name}
              </Link>
              <span className="text-xs text-muted-foreground">{snakeCaseToTitleCase(s.status)}</span>
              {s.assigneeName && <span className="text-xs text-muted-foreground">{s.assigneeName}</span>}
              {s.projectId !== projectId && s.projectName && (
                <span className="rounded border px-1.5 text-[11px] text-muted-foreground">{s.projectName}</span>
              )}
              {!readOnly && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                onClick={() => onRemove(s)}
                disabled={removing}
                aria-label={removeLabel(s)}
              >
                <X className="size-3.5" aria-hidden />
              </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
