import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, TrashIcon } from "lucide-react";

import { Project } from "@/features/projects/types";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/use-confirm";
import { STORY_DELETE_MESSAGE } from "./task-actions";

import { Task } from "../types";
import { useDeleteTask } from "../api/use-delete-task";

interface TaskBreadcrumbsProps {
  project: Project | null;
  task: Task;
};

export const TaskBreadcrumbs = ({
  project,
  task
}: TaskBreadcrumbsProps) => {
  const router = useRouter();
  const workspaceId = useWorkspaceId();

  const { mutate, isPending } = useDeleteTask();
  const [ConfirmDialog, confirm] = useConfirm(
    `Delete "${task.name}"?`,
    STORY_DELETE_MESSAGE,
    "destructive"
  );

  const handleDeleteTask = async () => {
    const ok = await confirm();
    if (!ok) return;

    mutate({ param: { taskId: task.$id } }, {
      onSuccess: () => {
        router.push(`/workspaces/${workspaceId}/tasks`);
      },
    });
  };

  return (
    <div className="flex items-center gap-x-2 min-w-0">
      <ConfirmDialog />
      {project ? (
        <>
          <ProjectAvatar
            name={project.name}
            image={project.imageUrl}
            className="size-6 lg:size-8"
          />
          <Link href={`/workspaces/${workspaceId}/projects/${project.$id}`}>
            <p className="text-sm lg:text-lg font-semibold text-muted-foreground hover:opacity-75 transition truncate max-w-[240px]" title={project.name}>
              {project.name}
            </p>
          </Link>
        </>
      ) : (
        <p className="text-sm lg:text-lg font-semibold text-muted-foreground">No project</p>
      )}
      <ChevronRightIcon className="size-4 lg:size-5 text-muted-foreground" />
      <p className="text-sm lg:text-lg font-semibold truncate min-w-0" title={task.name}>
        {task.name}
      </p>
      <Button
        onClick={handleDeleteTask}
        disabled={isPending}
        className="ml-auto"
        variant="destructive"
        size="sm"
        aria-label="Delete story"
      >
        <TrashIcon className="size-4 lg:mr-2" />
        <span className="hidden lg:block">Delete Story</span>
      </Button>
    </div>
  )
}