"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect } from "react";
import { useQueryState } from "nuqs";
import { Loader, PlusIcon } from "lucide-react";

import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { InlineError } from "@/components/inline-state";
import { Button } from "@/components/ui/button";
import { DottedSeparator } from "@/components/dotted-separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DataFilters } from "./data-filters";

import { columns } from "./columns";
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

import { TaskStatus } from "../types";
import { useGetTasks } from "../api/use-get-tasks";
import { useTaskFilters } from "../hooks/use-task-filters";
import { useCreateTaskModal } from "../hooks/use-create-task-modal";
import { useBulkUpdateTasks } from "../api/use-bulk-update-tasks";

const VIEW_STORAGE_KEY = "jm-task-view";
const VIEWS = ["table", "kanban", "calendar"];

interface TaskViewSwitcherProps {
  hideProjectFilter?: boolean;
};

export const TaskViewSwitcher = ({ hideProjectFilter }: TaskViewSwitcherProps) => {
  const [{
    status,
    assigneeId,
    projectId,
    dueDate,
    weight,
  }] = useTaskFilters();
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

  const { mutate: bulkUpdate } = useBulkUpdateTasks();

  const { 
    data: tasks, 
    isLoading: isLoadingTasks,
    isError: isTasksError,
    refetch: refetchTasks,
  } = useGetTasks({
    workspaceId,
    projectId: paramProjectId || projectId,
    assigneeId,
    status,
    dueDate,
    weight,
  });


  const onKanbanChange = useCallback((
    tasks: { $id: string; status: TaskStatus; position: number }[]
  ) => {
    bulkUpdate({
      json: { tasks },
    });
  }, [bulkUpdate]);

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
          <Button
            onClick={open}
            size="sm"
            className="w-full lg:w-auto"
          >
            <PlusIcon className="size-4 mr-2" />
            New
          </Button>
        </div>
        <DottedSeparator className="my-4" />
          <DataFilters hideProjectFilter={hideProjectFilter} />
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
              <DataTable columns={columns} data={tasks?.documents ?? []} />
            </TabsContent>  
            <TabsContent value="kanban" className="mt-0">
              <DataKanban onChange={onKanbanChange} data={tasks?.documents ?? []} />
            </TabsContent>  
            <TabsContent value="calendar" className="mt-0 h-full pb-4">
              <DataCalendar data={tasks?.documents ?? []} />
            </TabsContent>  
          </>
        )}
      </div>
    </Tabs>
  );
};
