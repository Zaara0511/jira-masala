import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { InferRequestType, InferResponseType } from "hono";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

type ResponseType = InferResponseType<typeof client.api.comments[":commentId"]["$patch"], 200>;
type RequestType = InferRequestType<typeof client.api.comments[":commentId"]["$patch"]>;

export const useUpdateComment = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<ResponseType, Error, RequestType>({
    mutationFn: async ({ param, json }) => {
      const response = await client.api.comments[":commentId"]["$patch"]({ param, json });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to update comment"));
      }

      return await response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["comments"] });
    },
    onError: (error) => {
      toast.error(error.message || "Could not update the comment");
    },
  });

  return mutation;
};
