import { useMutation, useQueryClient } from "@tanstack/react-query";
import { InferRequestType, InferResponseType } from "hono";
import { toast } from "sonner";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

import type { Comment } from "../types";

type ResponseType = InferResponseType<typeof client.api.comments["$post"], 200>;
type RequestType = InferRequestType<typeof client.api.comments["$post"]>;

type CommentList = { documents: Comment[]; total: number };

/** Marks a comment that is shown before the server has confirmed it. */
export const isPendingComment = (comment: Comment) => comment.$id.startsWith("optimistic-");

let optimisticCounter = 0;

export const useCreateComment = () => {
  const queryClient = useQueryClient();

  const mutation = useMutation<ResponseType, Error, RequestType, { key: unknown[]; previous?: CommentList; tempId: string }>({
    mutationFn: async ({ json }) => {
      const response = await client.api.comments["$post"]({ json });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to create comment"));
      }

      return await response.json();
    },
    // BUG-29: show the comment immediately instead of "No comments yet"
    // for several seconds, then swap in the saved version.
    onMutate: async ({ json }) => {
      const key = ["comments", json.taskId];
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CommentList>(key);
      const user = queryClient.getQueryData<{ $id: string; name?: string; email?: string }>(["current"]);
      const tempId = `optimistic-${++optimisticCounter}`;
      const now = new Date().toISOString();

      const optimistic = {
        $id: tempId,
        $createdAt: now,
        $updatedAt: now,
        $collectionId: "",
        $databaseId: "",
        $permissions: [],
        workspaceId: "",
        taskId: json.taskId,
        authorId: user?.$id ?? "",
        authorName: user?.name || user?.email || "You",
        content: json.content,
        isEdited: false,
      } as unknown as Comment;

      queryClient.setQueryData<CommentList>(key, (old) => ({
        documents: [...(old?.documents ?? []), optimistic],
        total: (old?.total ?? 0) + 1,
      }));

      return { key, previous, tempId };
    },
    onError: (error, _variables, context) => {
      if (context) queryClient.setQueryData(context.key, context.previous);
      toast.error(error.message || "Failed to create comment");
    },
    onSuccess: ({ data }, _variables, context) => {
      if (!context) return;
      queryClient.setQueryData<CommentList>(context.key, (old) => ({
        documents: (old?.documents ?? []).map((c) => (c.$id === context.tempId ? (data as unknown as Comment) : c)),
        total: old?.total ?? 1,
      }));
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["comments", variables.json.taskId] });
    },
  });

  return mutation;
};
