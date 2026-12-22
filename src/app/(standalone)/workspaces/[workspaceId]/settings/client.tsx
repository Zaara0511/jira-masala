"use client";

import { useGetWorkspace } from "@/features/workspaces/api/use-get-workspace";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { EditWorkspaceForm } from "@/features/workspaces/components/edit-workspace-form";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { WorkspacePermission } from "@/lib/rbac";

import { PageLoader } from "@/components/page-loader";
import { AppearanceSettings } from "@/components/themes/appearance-settings";
import { PageError } from "@/components/page-error";

export const WorkspaceIdSettingsClient = () => {
  const workspaceId = useWorkspaceId();
  const { data: initialValues, isLoading } = useGetWorkspace({ workspaceId });
  const { isAdmin, can, isLoading: isLoadingMember } = useCurrentMember({ workspaceId });

  if (isLoading || isLoadingMember) {
    return <PageLoader />
  }

  if (!initialValues) {
    return <PageError message="Workspace not found" />
  }

  return (
    <div className="w-full lg:max-w-xl">
      <EditWorkspaceForm
        initialValues={initialValues}
        canManage={isAdmin}
        canInvite={can(WorkspacePermission.INVITE_MEMBERS)}
        canDelete={can(WorkspacePermission.DELETE)}
      />
      <div className="mt-4">
        <AppearanceSettings />
      </div>
    </div>
  );
};
