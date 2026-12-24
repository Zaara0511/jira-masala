"use client";

import Link from "next/link";
import { parseAsStringEnum, useQueryState } from "nuqs";
import { PencilIcon } from "lucide-react";

import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { useGetProject } from "@/features/projects/api/use-get-project";
import { useGetProjectHealth } from "@/features/projects/api/use-get-project-health";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { ProjectHealth } from "@/features/projects/components/project-health";
import { TaskViewSwitcher } from "@/features/tasks/components/task-view-switcher";
import { BottleneckPanel } from "@/features/insights/components/bottleneck-panel";
import { useGetBottlenecks } from "@/features/insights/api/use-get-bottlenecks";
import { DependencyMap } from "@/features/dependencies/components/dependency-map";
import { useGetDependencyGraph } from "@/features/dependencies/api/use-dependencies";
import { SprintsPanel } from "@/features/sprints/components/sprints-panel";
import { EpicsPanel } from "@/features/epics/components/epics-panel";
import { EPICS_ENABLED, SPRINTS_ENABLED } from "@/config";

import { Button } from "@/components/ui/button";
import { PageError } from "@/components/page-error";
import { PageLoader } from "@/components/page-loader";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { countBlockedInProject } from "@/lib/dependency-counts";

// The Sprints and Epics tabs exist only when those features are switched on (their settings are present).
const TABS = [
  "stories",
  "health",
  "dependencies",
  ...(SPRINTS_ENABLED ? (["sprints"] as const) : []),
  ...(EPICS_ENABLED ? (["epics"] as const) : []),
] as const;
type Tab = "stories" | "health" | "dependencies" | "sprints" | "epics";

/**
 * Project workspace. Before Phase 1 this was one ~4,200 px page: health
 * metrics, a risk list, a bottleneck list repeating the same risks, then
 * the board. Now: a one-line summary, and tabs for Stories (default),
 * Health & risks, and Dependencies. The tab is in the URL (?tab=).
 */
export const ProjectIdClient = () => {
  const projectId = useProjectId();
  const { data: project, isLoading } = useGetProject({ projectId });
  const [tab, setTab] = useQueryState("tab", parseAsStringEnum([...TABS]).withDefault("stories"));

  if (isLoading) return <PageLoader />;
  if (!project) return <PageError message="Project not found" />;

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-x-2">
          <ProjectAvatar name={project.name} image={project.imageUrl} className="size-8" />
          <p className="truncate text-lg font-semibold" title={project.name}>{project.name}</p>
        </div>
        <Button variant="secondary" size="sm" asChild>
          <Link href={`/workspaces/${project.workspaceId}/projects/${project.$id}/settings`}>
            <PencilIcon className="mr-2 size-4" aria-hidden />
            Edit Project
          </Link>
        </Button>
      </div>

      <ProjectSummary workspaceId={project.workspaceId} projectId={project.$id} onOpen={setTab} />

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        {/* Wraps on narrow phones instead of widening the page. */}
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="stories">Stories</TabsTrigger>
          <TabsTrigger value="health">Health &amp; risks</TabsTrigger>
          <TabsTrigger value="dependencies">Dependencies</TabsTrigger>
          {SPRINTS_ENABLED && <TabsTrigger value="sprints">Sprints</TabsTrigger>}
          {EPICS_ENABLED && <TabsTrigger value="epics">Epics</TabsTrigger>}
        </TabsList>

        <TabsContent value="stories" className="mt-4">
          <TaskViewSwitcher hideProjectFilter />
        </TabsContent>

        <TabsContent value="health" className="mt-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ProjectHealth projectId={project.$id} showRisks={false} />
            <BottleneckPanel workspaceId={project.workspaceId} projectId={project.$id} showSnapshot={false} limit={5} />
          </div>
        </TabsContent>

        <TabsContent value="dependencies" className="mt-4">
          <DependencyMap workspaceId={project.workspaceId} projectId={project.$id} />
        </TabsContent>

        {SPRINTS_ENABLED && (
          <TabsContent value="sprints" className="mt-4">
            <SprintsPanel workspaceId={project.workspaceId} projectId={project.$id} />
          </TabsContent>
        )}

        {EPICS_ENABLED && (
          <TabsContent value="epics" className="mt-4">
            <EpicsPanel workspaceId={project.workspaceId} projectId={project.$id} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
};

/** One line of the most important numbers; each links to the tab with details. */
function ProjectSummary({ workspaceId, projectId, onOpen }: { workspaceId: string; projectId: string; onOpen: (tab: Tab) => void }) {
  const health = useGetProjectHealth({ workspaceId, projectId });
  const bottlenecks = useGetBottlenecks({ workspaceId, projectId });
  const graph = useGetDependencyGraph({ workspaceId, projectId });

  if (health.isLoading) return <Skeleton className="h-11 w-full" />;
  if (!health.data) return null;

  const h = health.data;
  const blocked = countBlockedInProject(graph.data?.nodes ?? []);
  const top = bottlenecks.data?.bottlenecks[0];
  const tone =
    h.healthStatus === "HEALTHY" || h.healthStatus === "GOOD"
      ? "text-emerald-700 dark:text-emerald-400"
      : h.healthStatus === "AT_RISK"
        ? "text-amber-700 dark:text-amber-400"
        : h.healthStatus === "NO_STORIES"
          ? "text-muted-foreground"
          : "text-destructive";

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm" role="group" aria-label="Project summary">
      <button type="button" onClick={() => onOpen("health")} className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Health{" "}
        <span data-health-text={h.healthStatus} className={cn("font-semibold tabular-nums", tone)}>
          {h.isEmpty ? "no stories yet" : `${h.healthScore}/100 · ${h.healthStatus.replace(/_/g, " ").toLowerCase()}`}
        </span>
      </button>
      <span>
        Done <span className="font-semibold tabular-nums">{h.completedTasks}/{h.totalTasks}</span>
      </span>
      <span>
        Overdue <span className={cn("font-semibold tabular-nums", h.overdueTaskCount > 0 && "text-destructive")}>{h.overdueTaskCount}</span>
      </span>
      <button type="button" onClick={() => onOpen("dependencies")} className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Blocked <span className={cn("font-semibold tabular-nums", blocked > 0 && "text-destructive")}>{blocked}</span>
      </button>
      {top && (
        <button
          type="button"
          onClick={() => onOpen("health")}
          className="min-w-0 max-w-full truncate rounded-sm text-left text-muted-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-auto"
          title={top.title}
        >
          Top risk: <span className="text-foreground">{top.title}</span>
        </button>
      )}
    </div>
  );
}
