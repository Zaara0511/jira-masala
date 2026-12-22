"use client";

import { useEffect } from "react";
import { ThemeArt } from "@/components/themes/theme-art";
import { useParams, usePathname } from "next/navigation";

import { UserButton } from "@/features/auth/components/user-button";
import { useGetProject } from "@/features/projects/api/use-get-project";

import { MobileSidebar } from "./mobile-sidebar";

import { GlobalSearch } from "@/features/search/components/global-search";
import { NotificationDropdown } from "@/features/notifications/components/notification-dropdown";
import { AIAssistantButton } from "@/features/ai/components/ai-assistant";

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
    case "insights":
      return { title: "Insights", description: "Where work is stuck, and what someone taking over needs to know" };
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
    // data-page-header: styling hook for the artistic themes.
    <header data-page-header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileSidebar />
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate text-lg font-semibold lg:text-2xl" title={title}>
            {title}
          </h1>
          <p className="hidden text-muted-foreground lg:block">
            {description}
          </p>
        </div>
        <ThemeArt slot="header" />
      </div>
      <div className="flex shrink-0 items-center gap-x-2 sm:gap-x-4">
        <GlobalSearch />
        <AIAssistantButton />
        <NotificationDropdown />
        <UserButton />
      </div>
    </header>
  );
};
