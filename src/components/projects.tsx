"use client";

import { useCurrentMember } from "@/features/members/api/use-current-member";
import { WorkspacePermission } from "@/lib/rbac";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RiAddCircleFill } from "react-icons/ri";

import { cn } from "@/lib/utils";

import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useCreateProjectModal } from "@/features/projects/hooks/use-create-project-modal";

export const Projects = () => {
  const pathname = usePathname();
  const { open } = useCreateProjectModal();
  const workspaceId = useWorkspaceId();
  const { can } = useCurrentMember({ workspaceId });
  const canCreate = can(WorkspacePermission.CREATE_PROJECT);
  const { data } = useGetProjects({
    workspaceId,
  });

  return (
    <div className="flex flex-col gap-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase text-muted-foreground">Projects</p>
        {canCreate && <button type="button" onClick={open} aria-label="Create project" className="rounded-full text-muted-foreground transition hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <RiAddCircleFill className="size-5" aria-hidden />
        </button>}
      </div>
      {data?.documents.map((project) => {
        const href = `/workspaces/${workspaceId}/projects/${project.$id}`;
        const isActive = pathname === href;

        return (
          <Link href={href} key={project.$id} aria-current={isActive ? "page" : undefined}>
            <div
              data-active={isActive ? "" : undefined}
              className={cn(
                "flex min-w-0 items-center gap-2.5 p-2.5 rounded-md hover:opacity-75 transition cursor-pointer text-neutral-500",
                isActive && "bg-background shadow-sm hover:opacity-100 text-primary"
              )}
            >
              <ProjectAvatar image={project.imageUrl} name={project.name} />
              <span className="min-w-0 truncate" title={project.name}>{project.name}</span>
            </div>
          </Link>
        )
      })}
    </div>
  );
};
