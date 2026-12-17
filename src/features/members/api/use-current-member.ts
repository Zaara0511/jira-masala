import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { workspaceCan, type WorkspacePermission, type WorkspaceRole } from "@/lib/rbac";

/**
 * The signed-in user's role and permissions in a workspace. For showing or
 * hiding controls only: the server checks every request itself. Refetched on
 * window focus, so a role change made elsewhere shows up quickly.
 */
export const useCurrentMember = ({ workspaceId }: { workspaceId: string }) => {
  const query = useQuery({
    queryKey: ["members", workspaceId, "me"],
    queryFn: async () => {
      const response = await client.api.members.me.$get({ query: { workspaceId } });
      if (!response.ok) {
        throw new Error("Failed to load your membership");
      }
      const { data } = await response.json();
      return data;
    },
    enabled: !!workspaceId,
    refetchOnWindowFocus: true,
  });

  const role = query.data?.role as WorkspaceRole | undefined;
  const can = (permission: WorkspacePermission) => workspaceCan(role, permission);

  return {
    ...query,
    role,
    can,
    /** Kept for existing callers: "can manage workspace settings". */
    isAdmin: can("workspace.settings.edit"),
  };
};
