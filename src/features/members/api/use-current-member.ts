import { useQuery } from "@tanstack/react-query";

import { client } from "@/lib/rpc";

import { MemberRole } from "../types";

/** The signed-in user's membership (and role) in a workspace (BUG-21). */
export const useCurrentMember = ({ workspaceId }: { workspaceId: string }) => {
  const query = useQuery({
    queryKey: ["members", workspaceId, "me"],
    queryFn: async () => {
      const response = await client.api.members.me.$get({ query: { workspaceId } });
      if (!response.ok) {
        throw new Error("Failed to load your membership");
      }
      const { data } = await response.json();
      return data;
    },
    enabled: !!workspaceId,
  });

  return { ...query, isAdmin: query.data?.role === MemberRole.ADMIN };
};
