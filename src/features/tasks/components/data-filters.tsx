import { FlagIcon, FolderIcon, ListChecksIcon, ScaleIcon, ShapesIcon, UserIcon, XIcon } from "lucide-react";
import { ESTIMATE_OPTIONS, PRIORITY_OPTIONS } from "@/lib/story-scales";

import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { useGetEpics } from "@/features/epics/api/use-epics";
import { NO_EPIC, epicColorClass, sortEpics } from "@/features/epics/lib/epics";
import { EPICS_ENABLED } from "@/config";

import { DatePicker } from "@/components/date-picker";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { TaskPriority, TaskStatus } from "../types";
import { useTaskFilters } from "../hooks/use-task-filters";
import { EVERYONE, useAnyTaskFilter, useAssigneeFilter } from "../hooks/use-assignee-filter";

interface DataFiltersProps {
  hideProjectFilter?: boolean;
  /** My Stories: no assignee in the URL means "me" (see useAssigneeFilter). */
  defaultToMine?: boolean;
};

export const DataFilters = ({ hideProjectFilter, defaultToMine = false }: DataFiltersProps) => {
  const workspaceId = useWorkspaceId();

  const { data: projects, isLoading: isLoadingProjects } = useGetProjects({ workspaceId });
  const { data: members, isLoading: isLoadingMembers } = useGetMembers({ workspaceId });

  const isLoading = isLoadingProjects || isLoadingMembers;

  const projectOptions = projects?.documents.map((project) => ({
    value: project.$id,
    label: project.name,
  }));

  const assignee = useAssigneeFilter(defaultToMine);

  const memberOptions = members?.documents.map((member) => {
    const name = member.$id === assignee.myId ? `${member.name} (you)` : member.name;
    return {
      value: member.$id,
      label: member.designation ? `${name} (${member.designation})` : name,
    };
  });

  const [{
    status,
    projectId,
    dueDate,
    weight,
    priority,
    epicId,
  }, setFilters] = useTaskFilters();
  // Epics belong to one project: the filter is offered on project pages only.
  const paramProjectId = useProjectId();
  const showEpicFilter = EPICS_ENABLED && !!hideProjectFilter && !!paramProjectId;
  const { data: epics } = useGetEpics(showEpicFilter ? paramProjectId : null);

  const onStatusChange = (value: string) => {
    setFilters({ status: value === "all" ? null : value as TaskStatus });
  };

  const onProjectChange = (value: string) => {
    setFilters({ projectId: value === "all" ? null : value as string });
  };

  const onWeightChange = (value: string) => {
    setFilters({ weight: value === "all" ? null : value });
  };

  // QA-10: one place to see and reset every filter (the assignee goes back to
  // the page's default: me on My Stories, everyone elsewhere).
  const anyFilter = useAnyTaskFilter(defaultToMine, hideProjectFilter);
  const clearAll = () =>
    setFilters({ status: null, assigneeId: null, projectId: hideProjectFilter ? projectId : null, dueDate: null, weight: null, priority: null, epicId: null });

  if (isLoading) return null;


  return (
    <div className="flex flex-col lg:flex-row lg:flex-wrap gap-2">
      <Select
        value={status ?? "all"}
        onValueChange={(value) => onStatusChange(value)}
      >
        <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by status">
          <div className="flex items-center pr-2">
            <ListChecksIcon className="size-4 mr-2" />
            <SelectValue placeholder="All statuses" />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectSeparator />
          {/* Workflow order, as on the board (QA-10). */}
          <SelectItem value={TaskStatus.BACKLOG}>Backlog</SelectItem>
          <SelectItem value={TaskStatus.TODO}>Todo</SelectItem>
          <SelectItem value={TaskStatus.IN_PROGRESS}>In Progress</SelectItem>
          <SelectItem value={TaskStatus.IN_REVIEW}>In Review</SelectItem>
          <SelectItem value={TaskStatus.DONE}>Done</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={assignee.selectValue}
        onValueChange={assignee.setAssignee}
      >
        <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by assignee">
          <div className="flex items-center pr-2">
            <UserIcon className="size-4 mr-2" />
            <SelectValue placeholder="Everyone" />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={EVERYONE}>Everyone</SelectItem>
          <SelectSeparator />
          {memberOptions?.map((member) => (
            <SelectItem key={member.value} value={member.value}>
              {member.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!hideProjectFilter && (
        <Select
          value={projectId ?? "all"}
          onValueChange={(value) => onProjectChange(value)}
        >
          <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by project">
            <div className="flex items-center pr-2">
              <FolderIcon className="size-4 mr-2" />
              <SelectValue placeholder="All projects" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All projects</SelectItem>
            <SelectSeparator />
            {projectOptions?.map((project) => (
              <SelectItem key={project.value} value={project.value}>
                {project.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {showEpicFilter && (
        <Select value={epicId ?? "all"} onValueChange={(value) => setFilters({ epicId: value === "all" ? null : value })}>
          <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by epic">
            <div className="flex items-center pr-2">
              <ShapesIcon className="size-4 mr-2" aria-hidden />
              <SelectValue placeholder="All epics" />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All epics</SelectItem>
            <SelectItem value={NO_EPIC}>No epic</SelectItem>
            {(epics?.length ?? 0) > 0 && <SelectSeparator />}
            {sortEpics(epics ?? []).map((e) => (
              <SelectItem key={e.$id} value={e.$id}>
                <span className="flex items-center gap-2">
                  <span className={`size-2.5 shrink-0 rounded-full ${epicColorClass(e.color)}`} aria-hidden />
                  {e.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        value={priority ?? "all"}
        onValueChange={(value) => setFilters({ priority: value === "all" ? null : (value as TaskPriority) })}
      >
        <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by priority">
          <div className="flex items-center pr-2">
            <FlagIcon className="size-4 mr-2" aria-hidden />
            <SelectValue placeholder="All priorities" />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All priorities</SelectItem>
          <SelectSeparator />
          {PRIORITY_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={weight === "unweighted" ? "none" : weight ?? "all"}
        onValueChange={(value) => onWeightChange(value)}
      >
        <SelectTrigger className="w-full lg:w-auto h-8" aria-label="Filter by estimate">
          <div className="flex items-center pr-2">
            <ScaleIcon className="size-4 mr-2" aria-hidden />
            <SelectValue placeholder="All estimates" />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All estimates</SelectItem>
          <SelectSeparator />
          {ESTIMATE_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value="none">No estimate</SelectItem>
        </SelectContent>
      </Select>
      <DatePicker
        placeholder="Due date"
        className="h-8 w-full lg:w-auto"
        compact
        value={dueDate ? new Date(dueDate) : undefined}
        onChange={(date) => {
          setFilters({ dueDate: date ? date.toISOString() : null })
        }}
        onClear={() => setFilters({ dueDate: null })}
        clearLabel="Clear due date filter"
      />
      {anyFilter && (
        <Button variant="ghost" size="sm" className="h-8 self-start lg:self-auto" onClick={clearAll}>
          <XIcon className="size-4 mr-1" aria-hidden />
          Clear filters
        </Button>
      )}
    </div>
  );
};

