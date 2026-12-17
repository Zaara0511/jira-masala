import { Loader } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/inline-state";

import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { EditTaskForm } from "./edit-task-form";
import { StoryDependencies } from "@/features/dependencies/components/story-dependencies";

import { useGetTask } from "../api/use-get-task";

interface EditTaskFormWrapperProps {
  onCancel: () => void;
  id: string;
};

export const EditTaskFormWrapper = ({
  onCancel,
  id,
}: EditTaskFormWrapperProps) => {
  const workspaceId = useWorkspaceId();

  const { data: initialValues, isLoading: isLoadingTask } = useGetTask({
    taskId: id,
  });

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

  const isLoading = isLoadingProjects || isLoadingMembers || isLoadingTask

  if (isLoading) {
    return (
      <Card className="w-full h-[714px] border-none shadow-none">
        <CardContent className="flex items-center justify-center h-full">
          <Loader className="size-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  if (!initialValues) {
    return (
      <Card className="w-full border-none shadow-none">
        <CardContent className="p-7">
          <InlineError message="This story could not be loaded. It may have been deleted." />
          <div className="mt-4 flex justify-end">
            <Button variant="secondary" onClick={onCancel}>Close</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      <EditTaskForm
        onCancel={onCancel}
        initialValues={initialValues}
        projectOptions={projectOptions ?? []}
        memberOptions={memberOptions ?? []}
      />
      <div className="px-7 pb-7">
        <p className="mb-2 text-xs text-muted-foreground">Dependency changes are saved immediately.</p>
        <StoryDependencies
          compact
          taskId={initialValues.$id}
          taskName={initialValues.name}
          workspaceId={initialValues.workspaceId}
          projectId={initialValues.projectId}
        />
      </div>
    </div>
  );
};
