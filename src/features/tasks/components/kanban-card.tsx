import { MoreHorizontal } from "lucide-react";

import { MemberAvatar } from "@/features/members/components/member-avatar";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";

import { DottedSeparator } from "@/components/dotted-separator";

import { TaskDate } from "./task-date";
import { TaskActions } from "./task-actions";
import { TaskEstimateBadge, TaskPriorityBadge } from "./story-badges";
import { DependencyIndicator } from "./dependency-indicator";

import { PopulatedTask, Task } from "../types";

interface KanbanCardProps {
  task: Task;
};

export const KanbanCard = ({ task: rawTask }: KanbanCardProps) => {
  const task = rawTask as PopulatedTask;
  return (
    // data-story-card: themes style this inner element (never the draggable wrapper).
    <div data-story-card className="bg-card text-card-foreground p-2.5 mb-1.5 rounded shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-x-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm line-clamp-2 [overflow-wrap:anywhere]" title={task.name}>{task.name}</p>
          <DependencyIndicator task={task} />
        </div>
        <TaskActions id={task.$id} projectId={task.projectId} name={task.name}>
          <button
            type="button"
            aria-label={`Actions for ${task.name}`}
            className="shrink-0 rounded-sm text-muted-foreground transition hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="size-[18px] stroke-1" aria-hidden />
          </button>
        </TaskActions>
      </div>
      <DottedSeparator />
      <div className="flex min-w-0 items-center gap-x-1.5">
        <MemberAvatar
          name={task.assignee?.name ?? "Unassigned"}
          fallbackClassName="text-[10px]"
        />
        <div className="size-1 shrink-0 rounded-full bg-border" aria-hidden />
        <TaskDate value={task.dueDate} status={task.status} className="text-xs" short />
      </div>
      {/* The project name shortens first; the badges stay whole and wrap below when space is tight. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <div className="flex min-w-0 basis-24 grow items-center gap-x-1.5">
          <ProjectAvatar
            name={task.project?.name ?? "No project"}
            image={task.project?.imageUrl}
            fallbackClassName="text-[10px]"
          />
          <span className="min-w-0 truncate text-xs font-medium" title={task.project?.name ?? "No project"}>{task.project?.name ?? "No project"}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <TaskPriorityBadge priority={task.priority} />
          <TaskEstimateBadge weight={task.weight} showEmpty={false} />
        </div>
      </div>
    </div>
  );
};

