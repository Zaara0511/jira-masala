import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";

type ResponseType = InferResponseType<typeof client.api.projects[":projectId"]["$delete"], 200>;
type RequestType = InferRequestType<typeof client.api.projects[":projectId"]["$delete"]>;

export const useDeleteProject = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<
    ResponseType,
    Error,
    RequestType
  >({
    mutationFn: async ({ param }) => {
      const response = await client.api.projects[":projectId"]["$delete"]({ param });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to delete project"));
      }

      return await response.json();
    },
    onSuccess: ({ data }) => {
      toast.success("Project deleted");

      queryClient.invalidateQueries({ queryKey: ["projects"] });
      // The project's stories were deleted with it.
      invalidateTaskData(queryClient);
      queryClient.invalidateQueries({ queryKey: ["project", data.$id] });
    },
    onError: (error) => {
      toast.error(error.message || "Failed to delete project");
    }
  });

  return mutation;
};
