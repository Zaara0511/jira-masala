import { InferResponseType } from "hono";
import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

export type HandoverBriefResponse = InferResponseType<typeof client.api.insights.handover["$get"], 200>["data"];

export const useGetHandover = ({ workspaceId, memberId, projectId }: { workspaceId: string; memberId: string | null; projectId?: string }) =>
  useQuery({
    queryKey: ["insights", "handover", workspaceId, memberId, projectId ?? null],
    queryFn: async () => {
      const response = await client.api.insights.handover.$get({
        query: { workspaceId, memberId: memberId!, ...(projectId ? { projectId } : {}) },
      });
      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Could not prepare the handover brief"));
      }
      const { data } = await response.json();
      return data;
    },
    enabled: !!workspaceId && !!memberId,
    staleTime: 60 * 1000,
  });
