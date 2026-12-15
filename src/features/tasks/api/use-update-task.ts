import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";

type ResponseType = InferResponseType<typeof client.api.tasks[":taskId"]["$patch"], 200>;
type RequestType = InferRequestType<typeof client.api.tasks[":taskId"]["$patch"]>;

export const useUpdateTask = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<
    ResponseType,
    Error,
    RequestType
  >({
    // POT-04: story edits from this tab are applied in order.
    scope: { id: "task-update" },
    mutationFn: async ({ json, param }) => {
      const response = await client.api.tasks[":taskId"]["$patch"]({ json, param });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to update story"));
      }

      return await response.json();
    },
    onSuccess: ({ data }) => {
      toast.success("Story updated");

      invalidateTaskData(queryClient, data.$id);
    },
    onError: (error) => {
      toast.error(error.message || "Failed to update story");
    }
  });

  return mutation;
};
