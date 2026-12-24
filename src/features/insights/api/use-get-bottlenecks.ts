import { InferResponseType } from "hono";
import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

export type BottleneckReportResponse = InferResponseType<typeof client.api.insights.bottlenecks["$get"], 200>["data"];

export const useGetBottlenecks = ({ workspaceId, projectId }: { workspaceId: string; projectId?: string }) =>
  useQuery({
    queryKey: ["insights", "bottlenecks", workspaceId, projectId ?? null],
    queryFn: async () => {
      const response = await client.api.insights.bottlenecks.$get({
        query: { workspaceId, ...(projectId ? { projectId } : {}) },
      });
      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Could not analyse bottlenecks"));
      }
      const { data } = await response.json();
      return data;
    },
    enabled: !!workspaceId,
    staleTime: 60 * 1000,
  });
