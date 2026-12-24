import { EPICS_ENABLED } from "@/config";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { useTaskFilters } from "./use-task-filters";

/** URL value for "Everyone" on My Stories, where no value means "me". */
export const EVERYONE = "all";

/**
 * The assignee filter (QA-6). On My Stories (`defaultToMine`), no assignee
 * in the URL means the signed-in member; `assigneeId=all` means everyone.
 * Elsewhere no value means everyone, as before. Everything lives in the URL,
 * so refresh, Back and shared links show the same list.
 *
 * `queryAssigneeId` is what to send to the API (null = no filter);
 * `ready` is false while "me" is still loading, so everyone's stories never
 * flash up first. `selectValue` is what the dropdown should show.
 */
export function useAssigneeFilter(defaultToMine = false) {
  const workspaceId = useWorkspaceId();
  const [{ assigneeId }, setFilters] = useTaskFilters();
  const me = useCurrentMember({ workspaceId });
  const myId = me.data?.$id ?? null;

  let queryAssigneeId: string | null;
  let ready = true;
  if (assigneeId === EVERYONE) queryAssigneeId = null;
  else if (assigneeId) queryAssigneeId = assigneeId;
  else if (defaultToMine) {
    queryAssigneeId = myId;
    ready = !!myId || me.isError;
  } else queryAssigneeId = null;

  const selectValue = assigneeId ?? (defaultToMine ? myId ?? "" : EVERYONE);

  const setAssignee = (value: string) => {
    if (value === EVERYONE) setFilters({ assigneeId: defaultToMine ? EVERYONE : null });
    else if (defaultToMine && value === myId) setFilters({ assigneeId: null }); // back to the default
    else setFilters({ assigneeId: value });
  };

  /** True when the assignee differs from the page's default (for "Clear filters"). */
  const isFiltered = defaultToMine ? !!assigneeId && assigneeId !== myId : !!assigneeId && assigneeId !== EVERYONE;

  return { queryAssigneeId, ready, selectValue, setAssignee, isFiltered, myId };
}

/**
 * Whether any filter differs from the page's default (QA-10, QA-16): status,
 * assignee, project (where shown), due date, estimate or priority.
 */
export function useAnyTaskFilter(defaultToMine = false, hideProjectFilter = false) {
  const [{ status, projectId, dueDate, weight, priority, epicId }] = useTaskFilters();
  const { isFiltered: assigneeFiltered } = useAssigneeFilter(defaultToMine);
  // The epic filter exists only on project pages with epics switched on.
  const epicFiltered = EPICS_ENABLED && hideProjectFilter && !!epicId;
  return !!status || assigneeFiltered || (!hideProjectFilter && !!projectId) || !!dueDate || !!weight || !!priority || epicFiltered;
}
