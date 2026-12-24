import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";

type ResponseType = InferResponseType<typeof client.api.tasks[":taskId"]["$delete"], 200>;
type RequestType = InferRequestType<typeof client.api.tasks[":taskId"]["$delete"]>;

export const useDeleteTask = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<
    ResponseType,
    Error,
    RequestType
  >({
    mutationFn: async ({ param }) => {
      const response = await client.api.tasks[":taskId"]["$delete"]({ param });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to delete story"));
      }

      return await response.json();
    },
    onSuccess: ({ data }) => {
      toast.success("Story deleted");

      invalidateTaskData(queryClient, data.$id);
    },
    onError: (error) => {
      toast.error(error.message || "Failed to delete story");
    }
  });

  return mutation;
};
