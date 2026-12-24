import { PencilIcon } from "lucide-react";

import { MemberAvatar } from "@/features/members/components/member-avatar";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { snakeCaseToTitleCase } from "@/lib/utils";
import { DottedSeparator } from "@/components/dotted-separator";

import { TaskDate } from "./task-date";
import { OverviewProperty } from "./overview-property";
import { TaskEstimateBadge, TaskPriorityBadge } from "./story-badges";

import { PopulatedTask, Task } from "../types";
import { useEditTaskModal } from "../hooks/use-edit-task-modal";

interface TaskOverviewProps {
  task: Task;
  /** Hide the Edit button (project viewers). */
  readOnly?: boolean;
};

export const TaskOverview = ({
  task: rawTask,
  readOnly = false,
}: TaskOverviewProps) => {
  const task = rawTask as PopulatedTask;
  const { open } = useEditTaskModal();

  return (
    <div className="flex flex-col gap-y-4 col-span-1">
      <div className="bg-muted rounded-lg p-4">
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">Overview</p>
          {!readOnly && (
          <Button onClick={() => open(task.$id)} size="sm" variant="secondary">
            <PencilIcon className="size-4 mr-2" />
            Edit
          </Button>
          )}
        </div>
        <DottedSeparator className="my-4" />
        <div className="flex flex-col gap-y-4">
          <OverviewProperty label="Assignee">
            <MemberAvatar
              name={task.assignee?.name ?? "Unassigned"}
              className="size-6"
            />
            <p className="text-sm font-medium">{task.assignee?.name ?? "Unassigned"}</p>
          </OverviewProperty>
          <OverviewProperty label="Due Date">
            <TaskDate value={task.dueDate} status={task.status} className="text-sm font-medium" />
          </OverviewProperty>
          <OverviewProperty label="Status">
            <Badge variant={task.status}>
              {snakeCaseToTitleCase(task.status)}
            </Badge>
          </OverviewProperty>
          <OverviewProperty label="Priority">
            <TaskPriorityBadge priority={task.priority} showNone />
          </OverviewProperty>
          <OverviewProperty label="Estimate">
            <TaskEstimateBadge weight={task.weight} />
          </OverviewProperty>
        </div>
      </div>
    </div>
  );
};

