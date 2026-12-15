import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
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
    mutationFn: async ({ json, param }) => {
      const response = await client.api.tasks[":taskId"]["$patch"]({ json, param });

      if (!response.ok) {
        throw new Error("Failed to update story");
      }

      return await response.json();
    },
    onSuccess: ({ data }) => {
      toast.success("Story updated");

      invalidateTaskData(queryClient, data.$id);
    },
    onError: () => {
      toast.error("Failed to update story");
    }
  });

  return mutation;
};
