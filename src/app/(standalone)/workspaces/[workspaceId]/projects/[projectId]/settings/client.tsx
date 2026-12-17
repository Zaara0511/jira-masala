"use client";

import { useGetProject } from "@/features/projects/api/use-get-project";
import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { EditProjectForm } from "@/features/projects/components/edit-project-form";
import { useProjectAccess } from "@/features/projects/api/use-project-access";
import { ProjectMembersPanel } from "@/features/projects/components/project-members-panel";
import { ProjectPermission } from "@/lib/rbac";

import { PageLoader } from "@/components/page-loader";
import { PageError } from "@/components/page-error";

export const ProjectIdSettingsClient = () => {
  const projectId = useProjectId();
  const { data: initialValues, isLoading } = useGetProject({ projectId });
  const access = useProjectAccess(initialValues ? projectId : null);

  if (isLoading || (initialValues && access.isLoading)) {
    return <PageLoader />
  }

  if (!initialValues) {
    return <PageError message="Project not found" />
  }

  return (
    <div className="flex w-full flex-col gap-4 lg:max-w-2xl">
      <EditProjectForm
        initialValues={initialValues}
        canEdit={access.can(ProjectPermission.EDIT_SETTINGS)}
        canDelete={access.canDeleteProject}
      />
      <ProjectMembersPanel projectId={projectId} />
    </div>
  )
};
