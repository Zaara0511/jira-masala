import { useRouter } from "next/navigation";
import { ExternalLinkIcon, PencilIcon, TrashIcon } from "lucide-react";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { useConfirm } from "@/hooks/use-confirm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useDeleteTask } from "../api/use-delete-task";
import { useProjectAccess } from "@/features/projects/api/use-project-access";
import { ProjectPermission } from "@/lib/rbac";
import { useEditTaskModal } from "../hooks/use-edit-task-modal";

interface TaskActionsProps {
  id: string;
  projectId: string;
  /** The story's name, shown in the delete dialog (QA-17). */
  name?: string;
  children: React.ReactNode;
};

/** What deleting a story removes (deleteTaskCascade). */
export const STORY_DELETE_MESSAGE = "Its comments, notifications and dependency links are deleted too. This can't be undone.";

export const TaskActions = ({ id, projectId, name, children }: TaskActionsProps) => {
  const workspaceId = useWorkspaceId();
  const router = useRouter();

  const { open } = useEditTaskModal();
  // Show only what the server will accept (it checks again on every request).
  const access = useProjectAccess(projectId);
  const canEdit = access.can(ProjectPermission.EDIT_STORIES) || access.can(ProjectPermission.CHANGE_STATUS);
  const canDelete = access.can(ProjectPermission.DELETE_STORIES);
  
  const [ConfirmDialog, confirm] = useConfirm(
    name ? `Delete "${name}"?` : "Delete this story?",
    STORY_DELETE_MESSAGE,
    "destructive"
  );
  const { mutate, isPending } = useDeleteTask();

  const onDelete = async () => {
    const ok = await confirm();
    if (!ok) return;

    mutate({ param: { taskId: id } });
  };

  const onOpenTask = () => {
    router.push(`/workspaces/${workspaceId}/tasks/${id}`);
  };

  const onOpenProject = () => {
    router.push(`/workspaces/${workspaceId}/projects/${projectId}`);
  };
  
  return (
    <div className="flex justify-end">
      <ConfirmDialog />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {children}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onClick={onOpenTask}
            className="font-medium p-[10px]"
          >
            <ExternalLinkIcon className="size-4 mr-2 stroke-2" />
            Story Details
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={onOpenProject}
            className="font-medium p-[10px]"
          >
            <ExternalLinkIcon className="size-4 mr-2 stroke-2" />
            Open Project
          </DropdownMenuItem>
          {canEdit && (
          <DropdownMenuItem
            onClick={() => open(id)}
            className="font-medium p-[10px]"
          >
            <PencilIcon className="size-4 mr-2 stroke-2" />
            Edit Story
          </DropdownMenuItem>
          )}
          {canDelete && (
          <DropdownMenuItem
            onClick={onDelete}
            disabled={isPending}
            className="text-destructive focus:text-destructive font-medium p-[10px]"
          >
            <TrashIcon className="size-4 mr-2 stroke-2" />
            Delete Story
          </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
