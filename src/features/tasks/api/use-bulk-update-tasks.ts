import { toast } from "sonner";
import { InferRequestType, InferResponseType } from "hono";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";

type ResponseType = InferResponseType<typeof client.api.tasks["bulk-update"]["$post"], 200>;
type RequestType = InferRequestType<typeof client.api.tasks["bulk-update"]["$post"]>;

export const useBulkUpdateTasks = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<
    ResponseType,
    Error,
    RequestType
  >({
    // POT-04: drags are saved one after another, in the order they happened,
    // so a fast series of moves can never be applied out of order.
    scope: { id: "kanban-bulk-update" },
    mutationFn: async ({ json }) => {
      const response = await client.api.tasks["bulk-update"]["$post"]({ json });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to update stories"));
      }

      return await response.json();
    },
    onSuccess: () => {
      toast.success("Stories updated");

      invalidateTaskData(queryClient);
    },
    onError: (error) => {
      toast.error(error.message || "Failed to update stories");
    }
  });

  return mutation;
};
