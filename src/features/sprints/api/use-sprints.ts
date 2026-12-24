import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { SPRINTS_ENABLED } from "@/config";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";
import { client } from "@/lib/rpc";

import type { SprintWithProgress } from "../types";

/** Sprints of one project with progress. Never requested when sprints are off. */
export const useGetSprints = (projectId: string) =>
  useQuery({
    queryKey: ["sprints", projectId],
    enabled: SPRINTS_ENABLED && !!projectId,
    queryFn: async () => {
      const res = await client.api.sprints.$get({ query: { projectId } });
      if (!res.ok) throw new Error(await readApiError(res, "Failed to load sprints"));
      const { data } = await res.json();
      return data.documents as unknown as SprintWithProgress[];
    },
  });

/** Shared mutation wiring: refresh sprints and every story-derived view. */
function useSprintMutation<V>(run: (vars: V) => Promise<Response>, messages: { success?: string; error: string }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: V) => {
      const res = await run(vars);
      if (!res.ok) throw new Error(await readApiError(res, messages.error));
      return res.json() as Promise<unknown>;
    },
    onSuccess: () => {
      if (messages.success) toast.success(messages.success);
      queryClient.invalidateQueries({ queryKey: ["sprints"] });
      invalidateTaskData(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
}

export const useCreateSprint = () =>
  useSprintMutation(
    (json: { projectId: string; name: string; startDate?: string; endDate?: string }) => client.api.sprints.$post({ json }),
    { success: "Sprint created", error: "Failed to create the sprint" },
  );

export const useUpdateSprint = () =>
  useSprintMutation(
    ({ sprintId, ...json }: { sprintId: string; name?: string; startDate?: string | null; endDate?: string | null }) =>
      client.api.sprints[":sprintId"].$patch({ param: { sprintId }, json }),
    { success: "Sprint updated", error: "Failed to update the sprint" },
  );

export const useDeleteSprint = () =>
  useSprintMutation(
    ({ sprintId }: { sprintId: string }) => client.api.sprints[":sprintId"].$delete({ param: { sprintId } }),
    { success: "Sprint deleted. Its stories were kept.", error: "Failed to delete the sprint" },
  );

export const useStartSprint = () =>
  useSprintMutation(
    ({ sprintId }: { sprintId: string }) => client.api.sprints[":sprintId"].start.$post({ param: { sprintId } }),
    { success: "Sprint started", error: "Failed to start the sprint" },
  );

export const useCompleteSprint = () =>
  useSprintMutation(
    ({ sprintId, ...json }: { sprintId: string; moveTo: "backlog" | "sprint"; targetSprintId?: string }) =>
      client.api.sprints[":sprintId"].complete.$post({ param: { sprintId }, json }),
    { success: "Sprint completed", error: "Failed to complete the sprint" },
  );

export const useAddSprintStories = () =>
  useSprintMutation(
    ({ sprintId, taskIds }: { sprintId: string; taskIds: string[] }) =>
      client.api.sprints[":sprintId"].stories.$post({ param: { sprintId }, json: { taskIds } }),
    { error: "Failed to add the stories" },
  );

export const useRemoveSprintStory = () =>
  useSprintMutation(
    ({ sprintId, taskId }: { sprintId: string; taskId: string }) =>
      client.api.sprints[":sprintId"].stories[":taskId"].$delete({ param: { sprintId, taskId } }),
    { error: "Failed to remove the story" },
  );
