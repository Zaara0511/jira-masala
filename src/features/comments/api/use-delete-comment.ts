import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { InferRequestType, InferResponseType } from "hono";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

type ResponseType = InferResponseType<typeof client.api.comments[":commentId"]["$delete"], 200>;
type RequestType = InferRequestType<typeof client.api.comments[":commentId"]["$delete"]>;

export const useDeleteComment = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<ResponseType, Error, RequestType>({
    mutationFn: async ({ param }) => {
      const response = await client.api.comments[":commentId"]["$delete"]({ param });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to delete comment"));
      }

      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["comments"] });
    },
    onError: (error) => {
      toast.error(error.message || "Could not delete the comment");
    },
  });

  return mutation;
};
