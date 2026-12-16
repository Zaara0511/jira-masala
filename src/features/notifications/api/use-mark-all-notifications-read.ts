import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { InferRequestType, InferResponseType } from "hono";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

type ResponseType = InferResponseType<typeof client.api.notifications["read-all"]["$post"], 200>;
type RequestType = InferRequestType<typeof client.api.notifications["read-all"]["$post"]>;

export const useMarkAllNotificationsRead = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<ResponseType, Error, RequestType>({
    mutationFn: async ({ json }) => {
      const response = await client.api.notifications["read-all"]["$post"]({ json });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to mark all notifications as read"));
      }

      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (error) => {
      toast.error(error.message || "Could not mark notifications as read");
    },
  });

  return mutation;
};
