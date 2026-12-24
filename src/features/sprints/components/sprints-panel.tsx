"use client";

import { useId, useMemo, useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";

import { ResponsiveModal } from "@/components/responsive-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectAccess } from "@/features/projects/api/use-project-access";
import { useGetTasks } from "@/features/tasks/api/use-get-tasks";
import type { Task } from "@/features/tasks/types";
import { useConfirm } from "@/hooks/use-confirm";
import { statusLabel } from "@/lib/activity-text";
import { toDateKey } from "@/lib/dates";
import { ProjectPermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";

import {
  useAddSprintStories,
  useCompleteSprint,
  useCreateSprint,
  useDeleteSprint,
  useGetSprints,
  useRemoveSprintStory,
  useStartSprint,
} from "../api/use-sprints";
import { SPRINT_NAME_MAX, SprintStatus, nextSprintName, sortSprints, sprintDatesError } from "../lib/sprints";
import type { SprintWithProgress } from "../types";

type SprintTask = Task & { sprintId?: string | null };

const shortDate = (value: string | null | undefined) => {
  const key = toDateKey(value);
  if (!key) return null;
  return new Date(`${key}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
};

const STATUS_TEXT: Record<string, string> = { ACTIVE: "Active", PLANNED: "Planned", COMPLETED: "Completed" };

/**
 * The project's Sprints tab: plan, start and complete sprints. Shown only
 * when sprints are switched on. Buttons follow the caller's project role;
 * the server checks every action again.
 */
export function SprintsPanel({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
  const sprints = useGetSprints(projectId);
  const tasks = useGetTasks({ workspaceId, projectId });
  const access = useProjectAccess(projectId);
  const canManage = access.can(ProjectPermission.EDIT_SETTINGS);
  const canPlan = access.can(ProjectPermission.PLAN_STORIES);

  const list = useMemo(() => sortSprints(sprints.data ?? []), [sprints.data]);
  const stories = useMemo(() => (tasks.data?.documents ?? []) as SprintTask[], [tasks.data]);
  const bySprint = useMemo(() => {
    const map = new Map<string, SprintTask[]>();
    for (const t of stories) if (t.sprintId) map.set(t.sprintId, [...(map.get(t.sprintId) ?? []), t]);
    return map;
  }, [stories]);
  // Stories that can be added: not in any open sprint (a story in a completed sprint stays there as history unless unfinished).
  const openIds = new Set(list.filter((s) => s.status !== SprintStatus.COMPLETED).map((s) => s.$id));
  const addable = stories.filter((t) => t.status !== "DONE" && !(t.sprintId && openIds.has(t.sprintId)));

  if (sprints.isLoading || tasks.isLoading) return <Skeleton className="h-40 w-full" />;
  if (sprints.isError) return <p role="alert" className="text-sm text-destructive">{sprints.error.message}</p>;

  const active = list.find((s) => s.status === SprintStatus.ACTIVE);
  const planned = list.filter((s) => s.status === SprintStatus.PLANNED);
  const completed = list.filter((s) => s.status === SprintStatus.COMPLETED);

  return (
    <section aria-labelledby="sprints-heading" className="flex flex-col gap-4" data-sprints-panel>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="sprints-heading" className="text-base font-semibold">Sprints</h2>
          <p className="text-sm text-muted-foreground">One sprint can be active at a time. Deleting a sprint keeps its stories.</p>
        </div>
        {canManage && <CreateSprintForm projectId={projectId} suggestedName={nextSprintName(list.map((s) => s.name))} />}
      </div>

      {list.length === 0 && (
        <p className="rounded-lg border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          No sprints yet.{canManage ? " Create one to plan the next stretch of work." : ""}
        </p>
      )}

      {active && (
        <SprintCard
          sprint={active}
          stories={bySprint.get(active.$id) ?? []}
          addable={addable}
          canManage={canManage}
          canPlan={canPlan}
          plannedTargets={planned}
          hasActive
        />
      )}
      {planned.map((s) => (
        <SprintCard key={s.$id} sprint={s} stories={bySprint.get(s.$id) ?? []} addable={addable} canManage={canManage} canPlan={canPlan} plannedTargets={[]} hasActive={!!active} />
      ))}
      {completed.length > 0 && (
        <details className="rounded-lg border bg-card px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Completed sprints ({completed.length})</summary>
          <ul className="mt-3 flex flex-col gap-2">
            {completed.map((s) => (
              <li key={s.$id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-sprint-id={s.$id}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{s.name}</span>
                <span className="tabular-nums text-muted-foreground">
                  {s.progress.doneStories}/{s.progress.stories} stories · {s.progress.donePoints}/{s.progress.points} points
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${percent}%` }} />
    </div>
  );
}

function SprintCard({
  sprint,
  stories,
  addable,
  canManage,
  canPlan,
  plannedTargets,
  hasActive,
}: {
  sprint: SprintWithProgress;
  stories: SprintTask[];
  addable: SprintTask[];
  canManage: boolean;
  canPlan: boolean;
  plannedTargets: SprintWithProgress[];
  hasActive: boolean;
}) {
  const start = useStartSprint();
  const remove = useRemoveSprintStory();
  const del = useDeleteSprint();
  const [DeleteDialog, confirmDelete] = useConfirm(
    `Delete ${sprint.name}?`,
    "The sprint is removed. Its stories are kept and simply leave the sprint.",
    "destructive",
    { confirm: "Delete sprint" },
  );
  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState(false);
  const p = sprint.progress;
  const isActive = sprint.status === SprintStatus.ACTIVE;
  const dates = [shortDate(sprint.startDate), shortDate(sprint.endDate)].filter(Boolean).join(" – ");
  const headingId = useId();

  return (
    <article aria-labelledby={headingId} className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4", isActive && "border-primary")} data-sprint-id={sprint.$id} data-sprint-status={sprint.status}>
      <DeleteDialog />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="font-semibold [overflow-wrap:anywhere]">{sprint.name}</h3>
          <p className="text-xs text-muted-foreground">
            <Badge variant={isActive ? "default" : "secondary"} className="mr-2 align-middle">{STATUS_TEXT[sprint.status]}</Badge>
            {dates || "No dates set"}
          </p>
          {canManage && sprint.status === SprintStatus.PLANNED && hasActive && (
            <p id={`${headingId}-wait`} className="mt-1 text-xs text-muted-foreground">Can start once the active sprint is completed.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canPlan && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <PlusIcon className="mr-1 size-4" aria-hidden />
              Add stories
            </Button>
          )}
          {canManage && sprint.status === SprintStatus.PLANNED && (
            <Button
              size="sm"
              variant={hasActive ? "outline" : "primary"}
              disabled={hasActive || start.isPending}
              aria-describedby={hasActive ? `${headingId}-wait` : undefined}
              onClick={() => start.mutate({ sprintId: sprint.$id })}
            >
              Start sprint
            </Button>
          )}
          {canManage && isActive && (
            <Button size="sm" onClick={() => setCompleting(true)}>Complete sprint</Button>
          )}
          {canManage && (
            <Button size="sm" variant="ghost" disabled={del.isPending} onClick={async () => (await confirmDelete()) && del.mutate({ sprintId: sprint.$id })}>
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <ProgressBar percent={p.percent} label={`${sprint.name} progress`} />
        <p className="text-sm tabular-nums" data-sprint-progress>
          {p.doneStories} of {p.stories} {p.stories === 1 ? "story" : "stories"} done · {p.donePoints} of {p.points} points · {p.percent}%
        </p>
      </div>

      {stories.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border" aria-label={`Stories in ${sprint.name}`}>
          {stories.map((t) => (
            <li key={t.$id} className="flex items-center gap-2 px-3 py-2 text-sm" data-sprint-story={t.$id}>
              <span className={cn("min-w-0 flex-1 truncate", t.status === "DONE" && "text-muted-foreground line-through")} title={t.name}>{t.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{statusLabel(t.status)}</span>
              {typeof t.weight === "number" && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t.weight} pts</span>}
              {canPlan && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  aria-label={`Remove ${t.name} from ${sprint.name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ sprintId: sprint.$id, taskId: t.$id })}
                >
                  <XIcon className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No stories in this sprint yet.</p>
      )}

      {adding && <AddStoriesDialog sprint={sprint} addable={addable} onClose={() => setAdding(false)} />}
      {completing && <CompleteSprintDialog sprint={sprint} unfinished={p.stories - p.doneStories} targets={plannedTargets} onClose={() => setCompleting(false)} />}
    </article>
  );
}

function CreateSprintForm({ projectId, suggestedName }: { projectId: string; suggestedName: string }) {
  const create = useCreateSprint();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const ids = { name: useId(), start: useId(), end: useId() };
  const datesError = sprintDatesError(startDate || null, endDate || null);

  const close = () => {
    setOpen(false);
    setName("");
    setStart("");
    setEnd("");
  };

  return (
    <>
      <Button size="sm" onClick={() => { setName(suggestedName); setOpen(true); }}>
        <PlusIcon className="mr-1 size-4" aria-hidden />
        New sprint
      </Button>
      <ResponsiveModal open={open} onOpenChange={(o) => !o && close()} title="New sprint">
        <form
          className="flex flex-col gap-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (datesError || !name.trim()) return;
            create.mutate(
              { projectId, name: name.trim(), ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) },
              { onSuccess: close },
            );
          }}
        >
          <h2 className="text-lg font-semibold">New sprint</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.name}>Name</Label>
            <Input id={ids.name} value={name} maxLength={SPRINT_NAME_MAX} required onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.start}>Start date (optional)</Label>
              <Input id={ids.start} type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.end}>End date (optional)</Label>
              <Input id={ids.end} type="date" value={endDate} aria-invalid={!!datesError} aria-describedby={datesError ? `${ids.end}-error` : undefined} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          {datesError && <p id={`${ids.end}-error`} role="alert" className="text-sm text-destructive">{datesError}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={create.isPending || !!datesError || !name.trim()}>Create sprint</Button>
          </div>
        </form>
      </ResponsiveModal>
    </>
  );
}

function AddStoriesDialog({ sprint, addable, onClose }: { sprint: SprintWithProgress; addable: SprintTask[]; onClose: () => void }) {
  const add = useAddSprintStories();
  const [picked, setPicked] = useState<string[]>([]);
  const baseId = useId();
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const choices = addable.filter((t) => t.sprintId !== sprint.$id).slice(0, 100);

  return (
    <ResponsiveModal open onOpenChange={(o) => !o && onClose()} title={`Add stories to ${sprint.name}`}>
      <div className="flex flex-col gap-4 p-6">
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">Add stories to {sprint.name}</h2>
        {choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every unfinished story is already in a sprint.</p>
        ) : (
          <fieldset className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
            <legend className="mb-2 text-sm text-muted-foreground">Unfinished stories that are not in an open sprint</legend>
            {choices.map((t) => (
              <div key={t.$id} className="flex items-center gap-2">
                <Checkbox id={`${baseId}-${t.$id}`} checked={picked.includes(t.$id)} onCheckedChange={(v) => toggle(t.$id, v === true)} />
                <Label htmlFor={`${baseId}-${t.$id}`} className="min-w-0 flex-1 truncate font-normal" title={t.name}>{t.name}</Label>
                <span className="shrink-0 text-xs text-muted-foreground">{statusLabel(t.status)}</span>
              </div>
            ))}
          </fieldset>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={picked.length === 0 || add.isPending}
            onClick={() => add.mutate({ sprintId: sprint.$id, taskIds: picked }, { onSuccess: onClose })}
          >
            Add {picked.length || ""} {picked.length === 1 ? "story" : "stories"}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}

function CompleteSprintDialog({ sprint, unfinished, targets, onClose }: { sprint: SprintWithProgress; unfinished: number; targets: SprintWithProgress[]; onClose: () => void }) {
  const complete = useCompleteSprint();
  const [choice, setChoice] = useState<string>("backlog");
  const name = useId();

  return (
    <ResponsiveModal open onOpenChange={(o) => !o && onClose()} title={`Complete ${sprint.name}`}>
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          complete.mutate(
            choice === "backlog" ? { sprintId: sprint.$id, moveTo: "backlog" } : { sprintId: sprint.$id, moveTo: "sprint", targetSprintId: choice },
            { onSuccess: onClose },
          );
        }}
      >
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">Complete {sprint.name}</h2>
        {unfinished === 0 ? (
          <p className="text-sm text-muted-foreground">Every story in this sprint is done.</p>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm">
              {unfinished} unfinished {unfinished === 1 ? "story goes" : "stories go"} to:
            </legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name={name} value="backlog" checked={choice === "backlog"} onChange={() => setChoice("backlog")} className="size-4 accent-primary" />
              No sprint (back to the backlog)
            </label>
            {targets.map((t) => (
              <label key={t.$id} className="flex items-center gap-2 text-sm">
                <input type="radio" name={name} value={t.$id} checked={choice === t.$id} onChange={() => setChoice(t.$id)} className="size-4 accent-primary" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{t.name}</span>
              </label>
            ))}
            <p className="text-xs text-muted-foreground">Story statuses stay as they are. Done stories stay in this sprint.</p>
          </fieldset>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={complete.isPending}>Complete sprint</Button>
        </div>
      </form>
    </ResponsiveModal>
  );
}
