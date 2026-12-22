import { FlagIcon, FolderIcon, ListChecksIcon, ScaleIcon, UserIcon } from "lucide-react";
import { ESTIMATE_OPTIONS, PRIORITY_OPTIONS } from "@/lib/story-scales";

import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { DatePicker } from "@/components/date-picker";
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
import { EVERYONE, useAssigneeFilter } from "../hooks/use-assignee-filter";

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
  }, setFilters] = useTaskFilters();

  const onStatusChange = (value: string) => {
    setFilters({ status: value === "all" ? null : value as TaskStatus });
  };

  const onProjectChange = (value: string) => {
    setFilters({ projectId: value === "all" ? null : value as string });
  };

  const onWeightChange = (value: string) => {
    setFilters({ weight: value === "all" ? null : value });
  };

  if (isLoading) return null;


  return (
    <div className="flex flex-col lg:flex-row lg:flex-wrap gap-2">
      <Select
        defaultValue={status ?? undefined}
        onValueChange={(value) => onStatusChange(value)}
      >
        <SelectTrigger className="w-full lg:w-auto h-8">
          <div className="flex items-center pr-2">
            <ListChecksIcon className="size-4 mr-2" />
            <SelectValue placeholder="All statuses" />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectSeparator />
          <SelectItem value={TaskStatus.BACKLOG}>Backlog</SelectItem>
          <SelectItem value={TaskStatus.IN_PROGRESS}>In Progress</SelectItem>
          <SelectItem value={TaskStatus.IN_REVIEW}>In Review</SelectItem>
          <SelectItem value={TaskStatus.TODO}>Todo</SelectItem>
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
          defaultValue={projectId ?? undefined}
          onValueChange={(value) => onProjectChange(value)}
        >
          <SelectTrigger className="w-full lg:w-auto h-8">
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
      />
    </div>
  );
};

