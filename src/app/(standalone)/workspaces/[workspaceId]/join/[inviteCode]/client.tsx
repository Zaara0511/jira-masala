"use client";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useInviteCode } from "@/features/workspaces/hooks/use-invite-code";
import { useGetWorkspaceInfo } from "@/features/workspaces/api/use-get-workspace-info";
import { JoinWorkspaceForm } from "@/features/workspaces/components/join-workspace-form";

import { PageError } from "@/components/page-error";
import { PageLoader } from "@/components/page-loader";

export const WorkspaceIdJoinClient = () => {
  const workspaceId = useWorkspaceId();
  const inviteCode = useInviteCode();
  const { data: initialValues, isLoading } = useGetWorkspaceInfo({ workspaceId, inviteCode });

  if (isLoading) {
    return <PageLoader />
  }

  if (!initialValues) {
    return <PageError message="This invite link is invalid or has expired. Ask a workspace admin for a new one." />
  }

  return (
    <div className="w-full lg:max-w-xl">
      <JoinWorkspaceForm initialValues={initialValues} />
    </div>
  );
};
