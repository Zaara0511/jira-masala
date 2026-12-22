"use client";

import Link from "next/link";
import type { Column, ColumnDef } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, MoreVertical } from "lucide-react";

import { MemberAvatar } from "@/features/members/components/member-avatar";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { snakeCaseToTitleCase } from "@/lib/utils";

import { TaskDate } from "./task-date";
import { TaskActions } from "./task-actions";
import { TaskEstimateBadge, TaskPriorityBadge } from "./story-badges";
import { DependencyIndicator } from "./dependency-indicator";

import { PopulatedTask, Task } from "../types";

/**
 * A column header: a sort button when the column can be sorted (on the
 * server, see SORT_FIELDS in the tasks route), plain text otherwise, so no
 * header pretends to sort.
 */
function Header<T>({ column, label }: { column: Column<T, unknown>; label: string }) {
  if (!column.getCanSort()) return <span className="px-2 text-sm font-medium">{label}</span>;
  const sorted = column.getIsSorted();
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <Button
      variant="ghost"
      className="px-2"
      onClick={() => column.toggleSorting(sorted === "asc")}
      aria-label={`Sort by ${label}${sorted ? `, currently ${sorted === "asc" ? "ascending" : "descending"}` : ""}`}
    >
      {label}
      <Icon className="ml-1 h-4 w-4" aria-hidden />
    </Button>
  );
}

/** Columns the server can sort by, mapped to the API's `sort` values. */
export const SERVER_SORT_KEYS: Record<string, "name" | "dueDate" | "status" | "estimate"> = {
  name: "name",
  dueDate: "dueDate",
  status: "status",
  weight: "estimate",
};

export const columns: ColumnDef<Task>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => <Header column={column} label="Story Name" />,
    cell: ({ row }) => {
      const task = row.original as PopulatedTask;
      // BUG-13: long (or unbroken) names are truncated, never widen the table.
      return (
        <div className="flex min-w-[8rem] max-w-[170px] items-center gap-2 2xl:max-w-[320px]">
          <Link
            href={`/workspaces/${task.workspaceId}/tasks/${task.$id}`}
            className="truncate font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            title={task.name}
          >
            {task.name}
          </Link>
          <DependencyIndicator task={task} />
        </div>
      );
    },
  },
  {
    accessorKey: "project",
    enableSorting: false,
    header: ({ column }) => <Header column={column} label="Project" />,
    cell: ({ row }) => {
      const project = (row.original as PopulatedTask).project;
      return (
        <div className="flex items-center gap-x-2 text-sm font-medium">
          <ProjectAvatar className="size-6" name={project?.name ?? "No project"} image={project?.imageUrl} />
          <p className="max-w-[80px] truncate 2xl:max-w-[200px]" title={project?.name}>{project?.name ?? "No project"}</p>
        </div>
      );
    },
  },
  {
    accessorKey: "assignee",
    enableSorting: false,
    header: ({ column }) => <Header column={column} label="Assignee" />,
    cell: ({ row }) => {
      const assignee = (row.original as PopulatedTask).assignee;
      return (
        <div className="flex items-center gap-x-2 text-sm font-medium">
          <MemberAvatar className="size-6" fallbackClassName="text-xs" name={assignee?.name ?? "Unassigned"} />
          <p className="max-w-[80px] truncate 2xl:max-w-[200px]" title={assignee?.name}>{assignee?.name ?? "Unassigned"}</p>
        </div>
      );
    },
  },
  {
    accessorKey: "dueDate",
    header: ({ column }) => <Header column={column} label="Due Date" />,
    cell: ({ row }) => <TaskDate value={row.original.dueDate} status={row.original.status} className="whitespace-nowrap" short />,
  },
  {
    accessorKey: "status",
    header: ({ column }) => <Header column={column} label="Status" />,
    cell: ({ row }) => <Badge variant={row.original.status} className="whitespace-nowrap">{snakeCaseToTitleCase(row.original.status)}</Badge>,
  },
  {
    accessorKey: "priority",
    enableSorting: false,
    header: ({ column }) => <Header column={column} label="Priority" />,
    cell: ({ row }) => <TaskPriorityBadge priority={row.original.priority} showNone />,
  },
  {
    accessorKey: "weight",
    header: ({ column }) => <Header column={column} label="Estimate" />,
    cell: ({ row }) => <TaskEstimateBadge weight={row.original.weight} />,
  },
  {
    id: "actions",
    enableSorting: false,
    cell: ({ row }) => (
      <TaskActions id={row.original.$id} projectId={row.original.projectId} name={row.original.name}>
        <Button variant="ghost" className="size-8 p-0" aria-label={`Actions for ${row.original.name}`}>
          <MoreVertical className="size-4" aria-hidden />
        </Button>
      </TaskActions>
    ),
  },
];
