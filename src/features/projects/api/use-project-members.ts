import { toast } from "sonner";
import { InferResponseType } from "hono";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import type { ProjectRole } from "@/lib/rbac";

export type ProjectMembersResponse = InferResponseType<(typeof client.api.projects)[":projectId"]["members"]["$get"], 200>["data"];

export const useGetProjectMembers = (projectId: string) =>
  useQuery({
    queryKey: ["project-members", projectId],
    queryFn: async () => {
      const response = await client.api.projects[":projectId"].members.$get({ param: { projectId } });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not load project members"));
      const { data } = await response.json();
      return data;
    },
    enabled: !!projectId,
  });

export const useSetProjectRole = (projectId: string) => {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, { memberId: string; role: ProjectRole | null }>({
    mutationFn: async ({ memberId, role }) => {
      const response = await client.api.projects[":projectId"].members[":memberId"].$put({ param: { projectId, memberId }, json: { role } });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not change the project role"));
      return response.json();
    },
    onSuccess: () => {
      toast.success("Project role updated");
      queryClient.invalidateQueries({ queryKey: ["project-members", projectId] });
      queryClient.invalidateQueries({ queryKey: ["project-access"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (error) => toast.error(error.message),
  });
};
