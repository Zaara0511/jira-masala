"use client";

import { useCanCreateStories } from "@/features/tasks/hooks/use-can-create-stories";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { WorkspacePermission } from "@/lib/rbac";
import Link from "next/link";
import { CalendarIcon, PlusIcon, SettingsIcon } from "lucide-react";

import { Task } from "@/features/tasks/types";
import { Member } from "@/features/members/types";
import { Project } from "@/features/projects/types";
import { useGetTasks } from "@/features/tasks/api/use-get-tasks";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useCreateTaskModal } from "@/features/tasks/hooks/use-create-task-modal";
import { useCreateProjectModal } from "@/features/projects/hooks/use-create-project-modal";
import { useGetWorkspaceAnalytics } from "@/features/workspaces/api/use-get-workspace-analytics";
import { TaskEstimateBadge, TaskPriorityBadge } from "@/features/tasks/components/story-badges";
import { isTerminal } from "@/lib/story-scales";


import { Button } from "@/components/ui/button";
import { PageError } from "@/components/page-error";
import { Analytics } from "@/components/analytics";
import { PageLoader } from "@/components/page-loader";
import { Card, CardContent } from "@/components/ui/card";
import { DottedSeparator } from "@/components/dotted-separator";
import { MemberAvatar } from "@/features/members/components/member-avatar";
import { cn } from "@/lib/utils";
import { localDateToKey, relativeDue } from "@/lib/dates";
import { ThemeArt } from "@/components/themes/theme-art";
import { TodaySection } from "@/features/workspaces/components/today-section";

/** BUG-27: "in 4 days" / "2 years ago", red when overdue. */
const DueLabel = ({ value, status }: { value: string; status: string }) => {
  const rel = relativeDue(value, localDateToKey(new Date()));
  if (!rel) return <span className="truncate">No due date</span>;
  // A finished story is never overdue; say it is done instead.
  if (isTerminal(status)) return <span className="truncate">Done</span>;
  return (
    <span className={cn("truncate", rel.overdue && "text-red-600 font-medium")}>
      {rel.overdue ? `Overdue · ${rel.label.toLowerCase()}` : `Due ${rel.label.toLowerCase()}`}
    </span>
  );
};

export const WorkspaceIdClient = () => {
  const workspaceId = useWorkspaceId();

  const { data: analytics, isLoading: isLoadingAnalytics } = useGetWorkspaceAnalytics({ workspaceId });
  // The 10 newest stories; the card links to the full, paginated list.
  const { data: tasks, isLoading: isLoadingTasks } = useGetTasks({ workspaceId, limit: 10 });
  const { data: projects, isLoading: isLoadingProjects } = useGetProjects({ workspaceId });
  const { data: members, isLoading: isLoadingMembers } = useGetMembers({ workspaceId });

  const isLoading =
    isLoadingAnalytics ||
    isLoadingTasks ||
    isLoadingProjects ||
    isLoadingMembers;

  // The "today" section loads on its own, above the existing Home content.
  let rest: React.ReactNode;
  if (isLoading) {
    rest = <PageLoader />;
  } else if (!analytics || !tasks || !projects || !members) {
    rest = <PageError message="Failed to load workspace data" />;
  } else {
    rest = (
      <>
        <Analytics data={analytics} />
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <TaskList data={tasks.documents} total={tasks.total} />
          <ProjectList data={projects.documents} total={projects.total} />
          <MembersList data={members.documents} total={members.total} />
        </div>
      </>
    );
  }

  return (
    <div className="h-full flex flex-col space-y-4">
      <TodaySection workspaceId={workspaceId} />
      {rest}
    </div>
  );
};

interface TaskListProps {
  data: Task[];
  total: number;
};

export const TaskList = ({ data, total }: TaskListProps) => {
  const workspaceId = useWorkspaceId();
  const { open: createTask } = useCreateTaskModal();
  const canCreate = useCanCreateStories();

  return (
    <div className="flex flex-col gap-y-4 col-span-1">
      <div className="bg-muted rounded-lg p-4">
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">
            Stories ({total})
          </p>
          {canCreate && (
            <Button variant="muted" size="icon" onClick={() => createTask()} aria-label="New story">
              <PlusIcon className="size-4 text-muted-foreground" aria-hidden />
            </Button>
          )}
        </div>
        <DottedSeparator className="my-4" />
        <ul className="flex flex-col gap-y-4">
          {data.map((task) => (
            <li key={task.$id}>
              <Link href={`/workspaces/${workspaceId}/tasks/${task.$id}`}>
                <Card className="shadow-none rounded-lg hover:opacity-75 transition">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between gap-x-2">
                      <p className="text-lg font-medium truncate">{task.name}</p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <TaskPriorityBadge priority={task.priority} />
                        <TaskEstimateBadge weight={task.weight} showEmpty={false} />
                      </div>
                    </div>

                    <div className="flex items-center gap-x-2 min-w-0">
                      <p className="truncate max-w-[50%]">{task.project?.name ?? "No project"}</p>
                      <div className="size-1 rounded-full bg-neutral-300" />
                      <div className="text-sm text-muted-foreground flex min-w-0 items-center">
                        <CalendarIcon className="size-3 mr-1 shrink-0" aria-hidden />
                        <DueLabel value={task.dueDate} status={task.status} />
                      </div>
                    </div>
                  </CardContent>
                </Card>

              </Link>
            </li>
          ))}
          <li className="text-sm text-muted-foreground text-center hidden first-of-type:block">
            <ThemeArt slot="empty" />
            No stories found
          </li>
        </ul>
        <Button variant="muted" className="mt-4 w-full" asChild>
          <Link href={`/workspaces/${workspaceId}/tasks`}>
            Show All
          </Link>
        </Button>
      </div>
    </div>
  );
};

interface ProjectListProps {
  data: Project[];
  total: number;
};

export const ProjectList = ({ data, total }: ProjectListProps) => {
  const { can } = useCurrentMember({ workspaceId: useWorkspaceId() });
  const canCreateProject = can(WorkspacePermission.CREATE_PROJECT);
  const workspaceId = useWorkspaceId();
  const { open: createProject } = useCreateProjectModal();

  return (
    <div className="flex flex-col gap-y-4 col-span-1">
      <div className="bg-card border rounded-lg p-4">
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">
            Projects ({total})
          </p>
          {canCreateProject && (
          <Button variant="secondary" size="icon" onClick={createProject} aria-label="Create project">
            <PlusIcon className="size-4 text-muted-foreground" aria-hidden />
          </Button>
          )}
        </div>
        <DottedSeparator className="my-4" />
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.map((project) => (
            <li key={project.$id}>
              <Link href={`/workspaces/${workspaceId}/projects/${project.$id}`}>
                <Card data-project-card className="shadow-none rounded-lg hover:opacity-75 transition">
                  <CardContent className="p-4 flex items-center gap-x-2.5">
                    <ProjectAvatar
                      className="size-12"
                      fallbackClassName="text-lg"
                      name={project.name}
                      image={project.imageUrl}
                    />
                    <p className="text-lg font-medium truncate">
                      {project.name}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
          <li className="text-sm text-muted-foreground text-center hidden first-of-type:block">
            No projects found
          </li>
        </ul>
      </div>
    </div>
  );
};

interface MembersListProps {
  data: Member[];
  total: number;
};

export const MembersList = ({ data, total }: MembersListProps) => {
  const workspaceId = useWorkspaceId();

  return (
    <div className="flex flex-col gap-y-4 col-span-1">
      <div className="bg-card border rounded-lg p-4">
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">
            Members ({total})
          </p>
          <Button asChild variant="secondary" size="icon">
            <Link href={`/workspaces/${workspaceId}/members`} aria-label="Manage members">
              <SettingsIcon className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </Button>
        </div>
        <DottedSeparator className="my-4" />
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.map((member) => (
            <li key={member.$id}>
              <Card className="shadow-none rounded-lg overflow-hidden">
                <CardContent className="p-3 flex flex-col items-center gap-x-2">
                  <MemberAvatar
                    className="size-12"
                    name={member.name}
                  />
                  <div className="flex w-full min-w-0 flex-col items-center text-center">
                    <p className="w-full truncate text-lg font-medium" title={member.name}>
                      {member.name}
                    </p>
                    <p className="w-full truncate text-sm text-muted-foreground" title={member.email}>
                      {member.email}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
          <li className="text-sm text-muted-foreground text-center hidden first-of-type:block">
            No members found
          </li>
        </ul>
      </div>
    </div>
  );
};
