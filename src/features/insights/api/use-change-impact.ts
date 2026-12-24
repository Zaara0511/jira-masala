import { InferRequestType, InferResponseType } from "hono";
import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

export type ChangeImpactResponse = InferResponseType<typeof client.api.insights["change-impact"]["$post"], 200>["data"];
export type ProposedChanges = InferRequestType<typeof client.api.insights["change-impact"]["$post"]>["json"]["changes"];

/**
 * Preview the effect of an edit before it is saved. Disabled when nothing
 * changed, so opening a form costs no request.
 */
export const useChangeImpact = (taskId: string | undefined, changes: ProposedChanges) => {
  const hasChanges = Object.values(changes).some((v) => v !== undefined);
  return useQuery({
    queryKey: ["insights", "change-impact", taskId, changes],
    queryFn: async () => {
      const response = await client.api.insights["change-impact"].$post({ json: { taskId: taskId!, changes } });
      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Could not preview the change"));
      }
      const { data } = await response.json();
      return data;
    },
    enabled: !!taskId && hasChanges,
    staleTime: 30 * 1000,
    placeholderData: (previous) => previous,
  });
};
