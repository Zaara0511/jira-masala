import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EPICS_ENABLED } from "@/config";
import { readApiError } from "@/lib/api-error";
import { invalidateTaskData } from "@/lib/query-invalidation";
import { client } from "@/lib/rpc";

import type { EpicColor } from "../lib/epics";
import type { EpicWithProgress } from "../types";

/** Epics of one project with progress. Never requested when epics are off. */
export const useGetEpics = (projectId: string | null | undefined) =>
  useQuery({
    queryKey: ["epics", projectId],
    enabled: EPICS_ENABLED && !!projectId,
    queryFn: async () => {
      const res = await client.api.epics.$get({ query: { projectId: projectId! } });
      if (!res.ok) throw new Error(await readApiError(res, "Failed to load epics"));
      const { data } = await res.json();
      return data.documents as unknown as EpicWithProgress[];
    },
  });

function useEpicMutation<V>(run: (vars: V) => Promise<Response>, messages: { success?: string; error: string }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: V) => {
      const res = await run(vars);
      if (!res.ok) throw new Error(await readApiError(res, messages.error));
      return res.json() as Promise<unknown>;
    },
    onSuccess: () => {
      if (messages.success) toast.success(messages.success);
      queryClient.invalidateQueries({ queryKey: ["epics"] });
      invalidateTaskData(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
}

export const useCreateEpic = () =>
  useEpicMutation((json: { projectId: string; name: string; color: EpicColor }) => client.api.epics.$post({ json }), {
    success: "Epic created",
    error: "Failed to create the epic",
  });

export const useUpdateEpic = () =>
  useEpicMutation(
    ({ epicId, ...json }: { epicId: string; name?: string; color?: EpicColor }) => client.api.epics[":epicId"].$patch({ param: { epicId }, json }),
    { success: "Epic updated", error: "Failed to update the epic" },
  );

export const useDeleteEpic = () =>
  useEpicMutation(({ epicId }: { epicId: string }) => client.api.epics[":epicId"].$delete({ param: { epicId } }), {
    success: "Epic deleted. Its stories were kept.",
    error: "Failed to delete the epic",
  });

export const useAddEpicStories = () =>
  useEpicMutation(
    ({ epicId, taskIds }: { epicId: string; taskIds: string[] }) => client.api.epics[":epicId"].stories.$post({ param: { epicId }, json: { taskIds } }),
    { error: "Failed to add the stories" },
  );

export const useRemoveEpicStory = () =>
  useEpicMutation(
    ({ epicId, taskId }: { epicId: string; taskId: string }) => client.api.epics[":epicId"].stories[":taskId"].$delete({ param: { epicId, taskId } }),
    { error: "Failed to remove the story" },
  );
