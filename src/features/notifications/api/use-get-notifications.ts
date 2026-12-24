import { useQuery } from "@tanstack/react-query";
import { client } from "@/lib/rpc";

interface UseGetNotificationsProps {
  workspaceId: string;
}

export const useGetNotifications = ({ workspaceId }: UseGetNotificationsProps) => {
  const query = useQuery({
    queryKey: ["notifications", workspaceId],
    queryFn: async () => {
      const response = await client.api.notifications.$get({ query: { workspaceId } });

      if (!response.ok) {
        throw new Error("Failed to fetch notifications");
      }

      const { data } = await response.json();
      return data;
    },
    // No polling of its own: live updates refresh this list when the
    // small "has anything changed?" check sees a new notification.
  });

  return query;
};
