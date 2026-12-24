import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";

import type { TaskStatus } from "../types";

export interface MoveTaskInput {
  taskId: string;
  status: TaskStatus;
  /** The visible card directly above the drop, if any. */
  afterId: string | null;
  /** The visible card directly below the drop, if any. */
  beforeId: string | null;
}

/**
 * Save one Kanban move (QA-4/5). The server places the card against the
 * whole column. Moves are saved one after another, in the order they happened.
 */
export const useMoveTask = () => {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, MoveTaskInput>({
    scope: { id: "kanban-move" },
    mutationFn: async ({ taskId, status, afterId, beforeId }) => {
      const response = await client.api.tasks[":taskId"].move.$post({
        param: { taskId },
        json: { status, afterId, beforeId },
      });
      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "The move could not be saved"));
      }
      return response.json();
    },
    onSuccess: () => {
      toast.success("Story moved");
    },
    onError: (error) => {
      toast.error(`${error.message || "The move could not be saved"}. The card was put back.`);
    },
    onSettled: () => {
      // Positions come from the server: refetch to show the saved order.
      invalidateTaskData(queryClient);
    },
  });
};
