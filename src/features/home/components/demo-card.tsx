import { MemberAvatar } from "@/features/members/components/member-avatar";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { DependencyIndicator } from "@/features/tasks/components/dependency-indicator";
import { TaskEstimateBadge, TaskPriorityBadge } from "@/features/tasks/components/story-badges";
import { TaskDate } from "@/features/tasks/components/task-date";
import type { PopulatedTask } from "@/features/tasks/types";
import { DottedSeparator } from "@/components/dotted-separator";

import { memberName, projectName, type DemoStory } from "../lib/demo-data";

interface DemoCardProps {
  story: DemoStory;
  dependencies: { openBlockers: number; blocking: number };
  /** Extra controls for the top-right corner (the live demo's Move menu). */
  action?: React.ReactNode;
}

/**
 * A story card with the same parts as the real board's KanbanCard: the
 * shared badges, due date, dependency marker and avatars. It has no
 * server-backed actions, so it works in the static preview and the demo.
 * Story text is rendered as plain text by React, never as HTML.
 */
export function DemoCard({ story, dependencies, action }: DemoCardProps) {
  const project = projectName(story.projectId);
  const assignee = memberName(story.assigneeId);
  // DependencyIndicator only reads `dependencies`.
  const asTask = { dependencies } as unknown as PopulatedTask;
  return (
    <div data-story-card className="space-y-2.5 rounded bg-card p-2.5 text-card-foreground shadow-sm">
      <div className="flex items-start justify-between gap-x-2">
        <div className="min-w-0 space-y-1">
          <p className="line-clamp-2 text-sm [overflow-wrap:anywhere]" title={story.name}>
            {story.name}
          </p>
          <DependencyIndicator task={asTask} />
        </div>
        {action}
      </div>
      <DottedSeparator />
      <div className="flex min-w-0 items-center gap-x-1.5">
        <MemberAvatar name={assignee} fallbackClassName="text-[10px]" />
        <span className="sr-only">Assigned to {assignee}.</span>
        <div className="size-1 shrink-0 rounded-full bg-border" aria-hidden />
        {story.dueDate ? (
          <TaskDate value={story.dueDate} status={story.status} className="text-xs" short />
        ) : (
          <span className="text-xs text-muted-foreground">No due date</span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <div className="flex min-w-0 basis-20 grow items-center gap-x-1.5">
          <ProjectAvatar name={project} fallbackClassName="text-[10px]" />
          <span className="min-w-0 truncate text-xs font-medium" title={project}>
            {project}
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <TaskPriorityBadge priority={story.priority} />
          <TaskEstimateBadge weight={story.weight} showEmpty={false} />
        </div>
      </div>
    </div>
  );
}
