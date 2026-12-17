import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { projectCan, type ProjectPermission, type ProjectRole } from "@/lib/rbac";

/** The caller's role and permissions in one project (UI hints; the server enforces). */
export const useProjectAccess = (projectId: string | undefined | null) => {
  const query = useQuery({
    queryKey: ["project-access", projectId],
    queryFn: async () => {
      const response = await client.api.projects[":projectId"].access.$get({ param: { projectId: projectId! } });
      if (!response.ok) throw new Error("Failed to load your project access");
      const { data } = await response.json();
      return data;
    },
    enabled: !!projectId,
    refetchOnWindowFocus: true,
  });
  const role = query.data?.role as ProjectRole | undefined;
  return {
    ...query,
    role,
    can: (permission: ProjectPermission) => projectCan(role, permission),
    canDeleteProject: !!query.data?.canDeleteProject,
  };
};
