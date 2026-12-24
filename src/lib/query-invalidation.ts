import type { QueryClient } from "@tanstack/react-query";

/**
 * Everything that is derived from stories (BUG-18). Any mutation that
 * creates, changes or deletes stories must refresh all of it, otherwise
 * the dashboard cards and Project Health show stale numbers until reload.
 */
export function invalidateTaskData(queryClient: QueryClient, taskId?: string) {
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  if (taskId) queryClient.invalidateQueries({ queryKey: ["task", taskId] });
  queryClient.invalidateQueries({ queryKey: ["workspace-analytics"] });
  queryClient.invalidateQueries({ queryKey: ["project-analytics"] });
  queryClient.invalidateQueries({ queryKey: ["project-health"] });
  queryClient.invalidateQueries({ queryKey: ["activities"] });
}
