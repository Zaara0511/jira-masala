import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { EPICS_ENABLED } from "@/config";
import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";

import { TaskPriority, TaskStatus } from "../types";

export type TaskSort = "createdAt" | "name" | "dueDate" | "status" | "estimate";

interface UseGetTasksProps {
  workspaceId: string;
  projectId?: string | null;
  status?: TaskStatus | null;
  search?: string | null;
  assigneeId?: string | null;
  dueDate?: string | null;
  /** Estimate filter: a point value or "none". */
  weight?: string | null;
  priority?: TaskPriority | null;
  /** An epic ID or "none"; sent only when epics are switched on. */
  epicId?: string | null;
  /** When set, the server returns one page of this size (table view). */
  limit?: number;
  offset?: number;
  sort?: TaskSort;
  order?: "asc" | "desc";
  enabled?: boolean;
};

export const useGetTasks = ({
  workspaceId,
  projectId,
  status,
  search,
  assigneeId,
  dueDate,
  weight,
  priority,
  epicId,
  limit,
  offset,
  sort,
  order,
  enabled = true,
}: UseGetTasksProps) => {
  const epic = EPICS_ENABLED ? epicId ?? undefined : undefined;
  const query = useQuery({
    queryKey: ["tasks", workspaceId, projectId, status, search, assigneeId, dueDate, weight, priority, limit, offset, sort, order, ...(epic ? [epic] : [])],
    queryFn: async () => {
      const response = await client.api.tasks.$get({
        query: {
          workspaceId,
          projectId: projectId ?? undefined,
          status: status ?? undefined,
          assigneeId: assigneeId ?? undefined,
          search: search ?? undefined,
          dueDate: dueDate ?? undefined,
          weight: weight ?? undefined,
          priority: priority ?? undefined,
          ...(epic ? { epicId: epic } : {}),
          limit: limit !== undefined ? String(limit) : undefined,
          offset: offset !== undefined ? String(offset) : undefined,
          sort,
          order,
        },
      });

      if (!response.ok) {
        throw new Error(await readApiError(response as unknown as Response, "Failed to fetch stories"));
      }

      const { data } = await response.json();

      return data;
    },
    enabled: enabled && !!workspaceId,
    // Keep the current page visible while the next one loads.
    placeholderData: limit !== undefined ? keepPreviousData : undefined,
  });

  return query;
};
