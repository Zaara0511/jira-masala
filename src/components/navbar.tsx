"use client";

import { useEffect } from "react";
import { useParams, usePathname } from "next/navigation";

import { UserButton } from "@/features/auth/components/user-button";
import { useGetProject } from "@/features/projects/api/use-get-project";

import { MobileSidebar } from "./mobile-sidebar";

import { GlobalSearch } from "@/features/search/components/global-search";
import { NotificationDropdown } from "@/features/notifications/components/notification-dropdown";

interface PageHeading {
  title: string;
  description: string;
}

/**
 * BUG-22: one heading per route instead of falling back to "Home".
 * Path shape: /workspaces/:workspaceId/<section>/<id?>
 */
export function headingForPath(pathname: string, projectName?: string): PageHeading {
  const [, , , section, id] = pathname.split("/");

  switch (section) {
    case undefined:
    case "":
      return { title: "Home", description: "Monitor all of your projects and stories here" };
    case "tasks":
      return id
        ? { title: "Story details", description: "Details, description and comments for this story" }
        : { title: "My Stories", description: "View all of your stories here" };
    case "projects":
      return { title: projectName ?? "Project", description: "View stories and health of this project" };
    case "notifications":
      return { title: "Notifications", description: "Mentions, assignments and comments for you" };
    case "activity":
      return { title: "Activity", description: "Recent changes across this workspace" };
    default:
      return { title: "Jira Masala", description: "" };
  }
}

export const Navbar = () => {
  const pathname = usePathname();
  const params = useParams<{ projectId?: string }>();
  const { data: project } = useGetProject({ projectId: params.projectId ?? "" });

  const { title, description } = headingForPath(pathname, params.projectId ? project?.name : undefined);

  // Keep the browser tab title in step with the heading.
  useEffect(() => {
    document.title = `${title} · Jira Masala`;
  }, [title]);

  return (
    <nav className="pt-4 px-6 flex items-center justify-between">
      <div className="flex-col hidden lg:flex min-w-0">
        <h1 className="text-2xl font-semibold truncate" title={title}>
          {title}
        </h1>
        <p className="text-muted-foreground">
          {description}
        </p>
      </div>
      <MobileSidebar />
      <div className="flex items-center gap-x-4">
        <GlobalSearch />
        <NotificationDropdown />
        <UserButton />
      </div>
    </nav>
  );
};
