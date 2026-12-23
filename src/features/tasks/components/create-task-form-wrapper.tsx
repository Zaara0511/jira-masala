import { Loader } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { CreateTaskForm } from "./create-task-form";
import { useCreateTaskModal } from "../hooks/use-create-task-modal";

interface CreateTaskFormWrapperProps {
  onCancel: () => void;
  /** After the story is saved (no "discard?" question). */
  onCreated?: () => void;
  /** Tells the dialog whether closing would lose anything. */
  onContentChange?: (hasContent: boolean) => void;
};

export const CreateTaskFormWrapper = ({
  onCancel,
  onCreated,
  onContentChange,
}: CreateTaskFormWrapperProps) => {
  const workspaceId = useWorkspaceId();
  // BUG-24: opened from a project page → that project is preselected.
  const currentProjectId = useProjectId();
  // QA-8: a Kanban column's "+" preselects that column's status.
  const { status: initialStatus } = useCreateTaskModal();

  const { data: projects, isLoading: isLoadingProjects } = useGetProjects({ workspaceId });
  const { data: members, isLoading: isLoadingMembers } = useGetMembers({ workspaceId });

  const projectOptions = projects?.documents.map((project) => ({
    id: project.$id,
    name: project.name,
    imageUrl: project.imageUrl,
  }));

  const memberOptions = members?.documents.map((member) => ({
    id: member.$id,
    name: member.name,
    designation: member.designation,
  }));

  const isLoading = isLoadingProjects || isLoadingMembers;

  if (isLoading) {
    return (
      <Card className="w-full h-[714px] border-none shadow-none">
        <CardContent className="flex items-center justify-center h-full">
          <Loader className="size-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  return (
    <CreateTaskForm
      onCancel={onCancel}
      onCreated={onCreated}
      onContentChange={onContentChange}
      projectOptions={projectOptions ?? []}
      memberOptions={memberOptions ?? []}
      defaultProjectId={
        projectOptions?.some((p) => p.id === currentProjectId) ? currentProjectId : undefined
      }
      defaultStatus={initialStatus ?? undefined}
    />
  );
};
