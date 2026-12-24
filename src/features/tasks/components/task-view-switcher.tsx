"use client";

import { EPICS_ENABLED } from "@/config";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SortingState } from "@tanstack/react-table";
import { parseAsInteger, parseAsStringEnum, useQueryState } from "nuqs";
import { Loader, PlusIcon } from "lucide-react";

import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { InlineError } from "@/components/inline-state";
import { Button } from "@/components/ui/button";
import { DottedSeparator } from "@/components/dotted-separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DataFilters } from "./data-filters";

import { columns, SERVER_SORT_KEYS } from "./columns";

const TABLE_PAGE_SIZE = 25;
import { DataTable } from "./data-table";

// Kanban (drag and drop) and Calendar (react-big-calendar) are only
// downloaded when their tab is opened; the table view does not need them.
const ViewLoading = () => (
  <div className="flex h-[200px] w-full items-center justify-center rounded-lg border" role="status" aria-label="Loading view">
    <Loader className="size-5 animate-spin text-muted-foreground" aria-hidden />
  </div>
);
const DataKanban = dynamic(() => import("./data-kanban").then((m) => m.DataKanban), { ssr: false, loading: ViewLoading });
const DataCalendar = dynamic(() => import("./data-calendar").then((m) => m.DataCalendar), { ssr: false, loading: ViewLoading });

import { useGetTasks } from "../api/use-get-tasks";
import { useTaskFilters } from "../hooks/use-task-filters";
import { useCreateTaskModal } from "../hooks/use-create-task-modal";
import { useCanCreateStories } from "../hooks/use-can-create-stories";
import { useMoveTask, type MoveTaskInput } from "../api/use-move-task";
import { useAnyTaskFilter, useAssigneeFilter } from "../hooks/use-assignee-filter";

const VIEW_STORAGE_KEY = "jm-task-view";
const VIEWS = ["table", "kanban", "calendar"];

interface TaskViewSwitcherProps {
  hideProjectFilter?: boolean;
  /** My Stories: show the signed-in member's stories unless another assignee (or Everyone) is chosen. */
  defaultToMine?: boolean;
};

export const TaskViewSwitcher = ({ hideProjectFilter, defaultToMine = false }: TaskViewSwitcherProps) => {
  const { queryAssigneeId: assigneeId, ready: assigneeReady } = useAssigneeFilter(defaultToMine);
  const isFiltered = useAnyTaskFilter(defaultToMine, hideProjectFilter);
  const [{
    status,
    projectId,
    dueDate,
    weight,
    priority,
    epicId,
  }] = useTaskFilters();
  // Table paging and sorting live in the URL, so a page can be linked to.
  const [page, setPage] = useQueryState("page", parseAsInteger.withDefault(1));
  const [sortParam, setSortParam] = useQueryState("sort", parseAsStringEnum(["name", "dueDate", "status", "estimate", "createdAt"]));
  const [orderParam, setOrderParam] = useQueryState("order", parseAsStringEnum(["asc", "desc"]));
  const [viewParam, setViewParam] = useQueryState("task-view");
  const view = viewParam ?? "table";

  // BUG-30: remember the chosen view, so coming back without ?task-view
  // (e.g. from the sidebar) restores it instead of resetting to Table.
  useEffect(() => {
    if (viewParam) return;
    const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
    if (stored && VIEWS.includes(stored)) setViewParam(stored);
  }, [viewParam, setViewParam]);

  const setView = (next: string) => {
    window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    setViewParam(next);
  };

  const workspaceId = useWorkspaceId();
  const paramProjectId = useProjectId();
  const { open } = useCreateTaskModal();
  const canCreate = useCanCreateStories(paramProjectId || null);

  const { mutate: moveTask } = useMoveTask();

  const filters = {
    workspaceId,
    projectId: paramProjectId || projectId,
    assigneeId,
    status,
    dueDate,
    weight,
    priority,
    // Epics belong to one project: the filter applies on project pages only.
    epicId: EPICS_ENABLED && hideProjectFilter ? epicId : null,
  };
  const filterKey = JSON.stringify(filters);

  // Back to page 1 whenever the filters change.
  const lastFilterKey = useRef(filterKey);
  useEffect(() => {
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey;
      if (page !== 1) setPage(1);
    }
  }, [filterKey, page, setPage]);

  const isTable = view === "table";
  // The calendar opens on the current month and keeps the month being viewed
  // while data refreshes or filters change (the calendar remounts then).
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const pageIndex = Math.max(0, page - 1);

  // Table: one server page. Board and calendar: a bounded list.
  const tablePage = useGetTasks({
    ...filters,
    limit: TABLE_PAGE_SIZE,
    offset: pageIndex * TABLE_PAGE_SIZE,
    sort: sortParam ?? undefined,
    order: orderParam ?? undefined,
    enabled: isTable && assigneeReady,
  });
  const boardList = useGetTasks({ ...filters, enabled: !isTable && assigneeReady });

  // A link to a page past the end (e.g. ?page=3 with a narrower filter)
  // shows the last page instead of an empty one.
  const tableTotal = tablePage.data?.total;
  useEffect(() => {
    if (!isTable || tableTotal === undefined || tablePage.isPlaceholderData) return;
    const lastPage = Math.max(1, Math.ceil(tableTotal / TABLE_PAGE_SIZE));
    if (page > lastPage) setPage(lastPage);
  }, [isTable, tableTotal, page, setPage, tablePage.isPlaceholderData]);
  const active = isTable ? tablePage : boardList;
  const tasks = active.data;
  const isLoadingTasks = active.isLoading || !assigneeReady;
  const isTasksError = active.isError;
  const refetchTasks = active.refetch;

  const sorting: SortingState = sortParam
    ? [{ id: Object.keys(SERVER_SORT_KEYS).find((k) => SERVER_SORT_KEYS[k] === sortParam) ?? "name", desc: orderParam !== "asc" }]
    : [];
  const onSortingChange = (next: SortingState) => {
    const first = next[0];
    const key = first ? SERVER_SORT_KEYS[first.id] : undefined;
    setSortParam(key ?? null);
    setOrderParam(key ? (first.desc ? "desc" : "asc") : null);
    setPage(1);
  };


  const onKanbanMove = useCallback((move: MoveTaskInput, { rollback }: { rollback: () => void }) => {
    moveTask(move, { onError: rollback });
  }, [moveTask]);

  return (
    <Tabs
      value={view}
      onValueChange={setView}
      className="flex-1 w-full border rounded-lg"
    >
      <div className="h-full flex flex-col overflow-auto p-4">
        <div className="flex flex-col gap-y-2 lg:flex-row justify-between items-center">
          <TabsList className="w-full lg:w-auto">
            <TabsTrigger
              className="h-8 w-full lg:w-auto"
              value="table"
            >
              Table
            </TabsTrigger>
            <TabsTrigger
              className="h-8 w-full lg:w-auto"
              value="kanban"
            >
              Kanban
            </TabsTrigger>
            <TabsTrigger
              className="h-8 w-full lg:w-auto"
              value="calendar"
            >
              Calendar
            </TabsTrigger>
          </TabsList>
          {canCreate && (
          <Button
            onClick={() => open()}
            size="sm"
            className="w-full lg:w-auto"
          >
            <PlusIcon className="size-4 mr-2" />
            New
          </Button>
          )}
        </div>
        <DottedSeparator className="my-4" />
          <DataFilters hideProjectFilter={hideProjectFilter} defaultToMine={defaultToMine} />
        <DottedSeparator className="my-4" />
        {isLoadingTasks ? (
          <div className="w-full border rounded-lg h-[200px] flex flex-col items-center justify-center" role="status" aria-label="Loading stories">
            <Loader className="size-5 animate-spin text-muted-foreground" aria-hidden />
          </div>
        ) : isTasksError ? (
          <InlineError message="Stories could not be loaded." onRetry={() => refetchTasks()} />
        ) : (
          <>
            <TabsContent value="table" className="mt-0">
              <DataTable
                columns={columns}
                data={tablePage.data?.documents ?? []}
                isFetching={tablePage.isFetching}
                isFiltered={isFiltered}
                onCreate={canCreate ? () => open() : undefined}
                sorting={sorting}
                onSortingChange={onSortingChange}
                pagination={{
                  pageIndex,
                  pageSize: TABLE_PAGE_SIZE,
                  total: tablePage.data?.total ?? 0,
                  onPageChange: (next) => setPage(next + 1),
                }}
              />
            </TabsContent>  
            {!isTable && tasks?.truncated && (
              <p role="status" className="mb-3 rounded-md border bg-muted/50 p-2.5 text-sm text-muted-foreground">
                Showing the first {tasks.documents.length} of {tasks.total} stories. Narrow the filters to see the rest, or use the table view.
              </p>
            )}
            <TabsContent value="kanban" className="mt-0">
              <DataKanban onMove={onKanbanMove} data={tasks?.documents ?? []} />
            </TabsContent>  
            <TabsContent value="calendar" className="mt-0 h-full pb-4">
              <DataCalendar data={tasks?.documents ?? []} month={calendarMonth} onMonthChange={setCalendarMonth} />
            </TabsContent>  
          </>
        )}
      </div>
    </Tabs>
  );
};
