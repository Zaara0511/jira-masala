"use client";

import { useGetTask } from "@/features/tasks/api/use-get-task";
import { useTaskId } from "@/features/tasks/hooks/use-task-id";
import { TaskOverview } from "@/features/tasks/components/task-overview";
import { TaskBreadcrumbs } from "@/features/tasks/components/task-breadcrumbs";
import { TaskDescription } from "@/features/tasks/components/task-description";
import { CommentsSection } from "@/features/comments/components/comments-section";
import { StoryDependencies } from "@/features/dependencies/components/story-dependencies";
import { useProjectAccess } from "@/features/projects/api/use-project-access";
import { ProjectPermission } from "@/lib/rbac";

import { PageError } from "@/components/page-error";
import { PageLoader } from "@/components/page-loader";
import { DottedSeparator } from "@/components/dotted-separator";

export const TaskIdClient = () => {
  const taskId = useTaskId();
  const { data, isLoading } = useGetTask({ taskId });
  // Hide editing controls the caller's project role does not allow
  // (the API refuses them regardless).
  const access = useProjectAccess(data?.projectId ?? null);
  const canEdit = access.can(ProjectPermission.EDIT_STORIES);

  if (isLoading) {
    return <PageLoader />
  }

  if (!data) {
    return <PageError message="Story not found" />
  }

  return (
    <div className="flex flex-col">
      <TaskBreadcrumbs project={data.project} task={data} />
      <DottedSeparator className="my-6" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TaskOverview task={data} readOnly={!canEdit} />
        <TaskDescription task={data} readOnly={!canEdit} />
        <div className="lg:col-span-2">
          <StoryDependencies
            taskId={data.$id}
            taskName={data.name}
            workspaceId={data.workspaceId}
            projectId={data.projectId}
            readOnly={!access.can(ProjectPermission.MANAGE_DEPENDENCIES)}
          />
        </div>
        <CommentsSection projectId={data.projectId} readOnly={!access.can(ProjectPermission.COMMENT)} />
      </div>
    </div>
  );
};
