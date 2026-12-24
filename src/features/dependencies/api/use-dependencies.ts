import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

export type StoryDependenciesResponse = InferResponseType<typeof client.api.dependencies["$get"], 200>["data"];
export type DependencyGraphResponse = InferResponseType<typeof client.api.dependencies.graph["$get"], 200>["data"];

/** Everything that shows dependency state: story panels, lists, boards, insights. */
function invalidateDependencyViews(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ["dependencies"] });
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  queryClient.invalidateQueries({ queryKey: ["task"] });
  queryClient.invalidateQueries({ queryKey: ["insights"] });
  queryClient.invalidateQueries({ queryKey: ["project-health"] });
}

export const useGetStoryDependencies = (taskId: string | undefined) =>
  useQuery({
    queryKey: ["dependencies", "story", taskId],
    queryFn: async () => {
      const response = await client.api.dependencies.$get({ query: { taskId: taskId! } });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not load dependencies"));
      const { data } = await response.json();
      return data;
    },
    enabled: !!taskId,
  });

export const useGetDependencyGraph = ({ workspaceId, projectId }: { workspaceId: string; projectId?: string }) =>
  useQuery({
    queryKey: ["dependencies", "graph", workspaceId, projectId ?? null],
    queryFn: async () => {
      const response = await client.api.dependencies.graph.$get({ query: { workspaceId, ...(projectId ? { projectId } : {}) } });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not load dependencies"));
      const { data } = await response.json();
      return data;
    },
    enabled: !!workspaceId,
  });

type CreateRequest = InferRequestType<typeof client.api.dependencies["$post"]>;

export const useCreateDependency = () => {
  const queryClient = useQueryClient();
  return useMutation<InferResponseType<typeof client.api.dependencies["$post"], 200>, Error, CreateRequest>({
    mutationFn: async ({ json }) => {
      const response = await client.api.dependencies.$post({ json });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not add the dependency"));
      return await response.json();
    },
    onSuccess: () => {
      toast.success("Dependency added");
      invalidateDependencyViews(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
};

export const useDeleteDependency = () => {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, { dependencyId: string }>({
    mutationFn: async ({ dependencyId }) => {
      const response = await client.api.dependencies[":dependencyId"].$delete({ param: { dependencyId } });
      if (!response.ok) throw new Error(await readApiError(response as unknown as Response, "Could not remove the dependency"));
      return await response.json();
    },
    onSuccess: () => {
      toast.success("Dependency removed");
      invalidateDependencyViews(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
};
