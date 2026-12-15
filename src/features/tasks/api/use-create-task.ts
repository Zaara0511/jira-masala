import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { invalidateTaskData } from "@/lib/query-invalidation";

type ResponseType = InferResponseType<typeof client.api.tasks["$post"], 200>;
type RequestType = InferRequestType<typeof client.api.tasks["$post"]>;

export const useCreateTask = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<
    ResponseType,
    Error,
    RequestType
  >({
    mutationFn: async ({ json }) => {
      const response = await client.api.tasks["$post"]({ json });

      if (!response.ok) {
        throw new Error("Failed to create story");
      }

      return await response.json();
    },
    onSuccess: () => {
      toast.success("Story created");
      invalidateTaskData(queryClient);
    },
    onError: () => {
      toast.error("Failed to create story");
    }
  });

  return mutation;
};
