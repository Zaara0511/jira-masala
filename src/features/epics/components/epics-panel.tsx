"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { PencilIcon, PlusIcon, XIcon } from "lucide-react";

import { ResponsiveModal } from "@/components/responsive-modal";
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
import { ProjectPermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";

import { useAddEpicStories, useCreateEpic, useDeleteEpic, useGetEpics, useRemoveEpicStory, useUpdateEpic } from "../api/use-epics";
import { EPIC_COLORS, EPIC_COLOR_LABEL, EPIC_NAME_MAX, epicColorClass, sortEpics, type EpicColor } from "../lib/epics";
import type { EpicWithProgress } from "../types";

type EpicTask = Task & { epicId?: string | null };

/**
 * The project's Epics tab: group stories under coloured epics and follow
 * their progress. Shown only when epics are switched on. Buttons follow the
 * caller's project role; the server checks every action again.
 */
export function EpicsPanel({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
  const epics = useGetEpics(projectId);
  const tasks = useGetTasks({ workspaceId, projectId });
  const access = useProjectAccess(projectId);
  const canManage = access.can(ProjectPermission.EDIT_SETTINGS);
  const canPlan = access.can(ProjectPermission.PLAN_STORIES);
  const [creating, setCreating] = useState(false);

  const list = useMemo(() => sortEpics(epics.data ?? []), [epics.data]);
  const stories = useMemo(() => (tasks.data?.documents ?? []) as EpicTask[], [tasks.data]);
  const byEpic = useMemo(() => {
    const map = new Map<string, EpicTask[]>();
    for (const t of stories) if (t.epicId) map.set(t.epicId, [...(map.get(t.epicId) ?? []), t]);
    return map;
  }, [stories]);
  const ungrouped = stories.filter((t) => !t.epicId || !list.some((e) => e.$id === t.epicId)).length;

  if (epics.isLoading || tasks.isLoading) return <Skeleton className="h-40 w-full" />;
  if (epics.isError) return <p role="alert" className="text-sm text-destructive">{epics.error.message}</p>;

  return (
    <section aria-labelledby="epics-heading" className="flex flex-col gap-4" data-epics-panel>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="epics-heading" className="text-base font-semibold">Epics</h2>
          <p className="text-sm text-muted-foreground">
            Group related stories. {ungrouped} {ungrouped === 1 ? "story has" : "stories have"} no epic. Deleting an epic keeps its stories.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <PlusIcon className="mr-1 size-4" aria-hidden />
            New epic
          </Button>
        )}
      </div>

      {list.length === 0 && (
        <p className="rounded-lg border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          No epics yet.{canManage ? " Create one to group related stories." : ""}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {list.map((e) => (
          <EpicCard key={e.$id} epic={e} stories={byEpic.get(e.$id) ?? []} all={stories} epics={list} canManage={canManage} canPlan={canPlan} />
        ))}
      </div>

      {creating && <EpicForm projectId={projectId} onClose={() => setCreating(false)} />}
    </section>
  );
}

function ColorDot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block size-3 shrink-0 rounded-full ring-1 ring-black/10", epicColorClass(color), className)} aria-hidden />;
}

function EpicCard({
  epic,
  stories,
  all,
  epics,
  canManage,
  canPlan,
}: {
  epic: EpicWithProgress;
  stories: EpicTask[];
  all: EpicTask[];
  epics: EpicWithProgress[];
  canManage: boolean;
  canPlan: boolean;
}) {
  const remove = useRemoveEpicStory();
  const del = useDeleteEpic();
  const [DeleteDialog, confirmDelete] = useConfirm(
    `Delete ${epic.name}?`,
    "The epic is removed. Its stories are kept and simply have no epic.",
    "destructive",
    { confirm: "Delete epic" },
  );
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const p = epic.progress;
  const headingId = useId();

  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border bg-card p-4" data-epic-id={epic.$id} data-epic-color={epic.color}>
      <DeleteDialog />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ColorDot color={epic.color} className="size-3.5" />
          <h3 id={headingId} className="font-semibold [overflow-wrap:anywhere]">{epic.name}</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPlan && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <PlusIcon className="mr-1 size-4" aria-hidden />
              Add stories
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit ${epic.name}`}>
              <PencilIcon className="size-4" aria-hidden />
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="ghost" disabled={del.isPending} onClick={async () => (await confirmDelete()) && del.mutate({ epicId: epic.$id })}>
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div role="progressbar" aria-label={`${epic.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent} className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full transition-[width] motion-reduce:transition-none", epicColorClass(epic.color))} style={{ width: `${p.percent}%` }} />
        </div>
        <p className="text-sm tabular-nums" data-epic-progress>
          {p.doneStories} of {p.stories} {p.stories === 1 ? "story" : "stories"} done · {p.donePoints} of {p.points} points · {p.percent}%
        </p>
      </div>

      {stories.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border" aria-label={`Stories in ${epic.name}`}>
          {stories.map((t) => (
            <li key={t.$id} className="flex items-center gap-2 px-3 py-2 text-sm" data-epic-story={t.$id}>
              <span className={cn("min-w-0 flex-1 truncate", t.status === "DONE" && "text-muted-foreground line-through")} title={t.name}>{t.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{statusLabel(t.status)}</span>
              {canPlan && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  aria-label={`Remove ${t.name} from ${epic.name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ epicId: epic.$id, taskId: t.$id })}
                >
                  <XIcon className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No stories in this epic yet.</p>
      )}

      {stories.length > 0 && (
        <Link href={`?tab=stories&epicId=${encodeURIComponent(epic.$id)}`} className="self-start text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
          Show these stories in the list
        </Link>
      )}

      {adding && <AddStoriesDialog epic={epic} all={all} epics={epics} onClose={() => setAdding(false)} />}
      {editing && <EpicForm projectId={epic.projectId} epic={epic} onClose={() => setEditing(false)} />}
    </article>
  );
}

function EpicForm({ projectId, epic, onClose }: { projectId: string; epic?: EpicWithProgress; onClose: () => void }) {
  const create = useCreateEpic();
  const update = useUpdateEpic();
  const [name, setName] = useState(epic?.name ?? "");
  const [color, setColor] = useState<EpicColor>(epic?.color ?? EPIC_COLORS[0]);
  const nameId = useId();
  const group = useId();
  const title = epic ? `Edit ${epic.name}` : "New epic";
  const pending = create.isPending || update.isPending;

  return (
    <ResponsiveModal open onOpenChange={(o) => !o && onClose()} title={title}>
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = name.trim();
          if (!trimmed) return;
          if (epic) update.mutate({ epicId: epic.$id, name: trimmed, color }, { onSuccess: onClose });
          else create.mutate({ projectId, name: trimmed, color }, { onSuccess: onClose });
        }}
      >
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{title}</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId}>Name</Label>
          <Input id={nameId} value={name} maxLength={EPIC_NAME_MAX} required onChange={(e) => setName(e.target.value)} />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {EPIC_COLORS.map((c) => (
              <label key={c} className="relative cursor-pointer" title={EPIC_COLOR_LABEL[c]}>
                <input type="radio" name={group} value={c} checked={color === c} onChange={() => setColor(c)} className="peer sr-only" />
                <span className="sr-only">{EPIC_COLOR_LABEL[c]}</span>
                <span
                  className={cn(
                    "block size-8 rounded-full ring-1 ring-black/10 peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-checked:ring-offset-background peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring",
                    epicColorClass(c),
                  )}
                  aria-hidden
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending || !name.trim()}>{epic ? "Save epic" : "Create epic"}</Button>
        </div>
      </form>
    </ResponsiveModal>
  );
}

function AddStoriesDialog({ epic, all, epics, onClose }: { epic: EpicWithProgress; all: EpicTask[]; epics: EpicWithProgress[]; onClose: () => void }) {
  const add = useAddEpicStories();
  const [picked, setPicked] = useState<string[]>([]);
  const baseId = useId();
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const choices = all.filter((t) => t.epicId !== epic.$id).slice(0, 100);
  const epicName = (id: string | null | undefined) => epics.find((e) => e.$id === id)?.name;

  return (
    <ResponsiveModal open onOpenChange={(o) => !o && onClose()} title={`Add stories to ${epic.name}`}>
      <div className="flex flex-col gap-4 p-6">
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">Add stories to {epic.name}</h2>
        {choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every story of this project is already in this epic.</p>
        ) : (
          <fieldset className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
            <legend className="mb-2 text-sm text-muted-foreground">A story belongs to one epic; choosing one from another epic moves it here.</legend>
            {choices.map((t) => {
              const current = epicName(t.epicId);
              return (
                <div key={t.$id} className="flex items-center gap-2">
                  <Checkbox id={`${baseId}-${t.$id}`} checked={picked.includes(t.$id)} onCheckedChange={(v) => toggle(t.$id, v === true)} />
                  <Label htmlFor={`${baseId}-${t.$id}`} className="min-w-0 flex-1 truncate font-normal" title={t.name}>{t.name}</Label>
                  <span className="shrink-0 truncate text-xs text-muted-foreground max-w-[40%]">{current ? `in ${current}` : statusLabel(t.status)}</span>
                </div>
              );
            })}
          </fieldset>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={picked.length === 0 || add.isPending} onClick={() => add.mutate({ epicId: epic.$id, taskIds: picked }, { onSuccess: onClose })}>
            Add {picked.length || ""} {picked.length === 1 ? "story" : "stories"}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
