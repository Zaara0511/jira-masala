import { useCurrentMember } from "@/features/members/api/use-current-member";
import { useProjectAccess } from "@/features/projects/api/use-project-access";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { ProjectPermission, WorkspaceRole } from "@/lib/rbac";

/**
 * Whether to show "new story" buttons. In a project: the project permission.
 * Workspace-wide: everyone but workspace viewers (a viewer raised in one
 * project creates stories from that project's page). UI hint only; the API
 * checks story.create on the chosen project.
 */
export const useCanCreateStories = (projectId?: string | null) => {
  const workspaceId = useWorkspaceId();
  const member = useCurrentMember({ workspaceId });
  const project = useProjectAccess(projectId ?? null);
  if (projectId) return project.can(ProjectPermission.CREATE_STORIES);
  return !!member.role && member.role !== WorkspaceRole.VIEWER;
};
