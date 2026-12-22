"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, GitBranch, Lock } from "lucide-react";

import { EmptyState, InlineError } from "@/components/inline-state";
import { SectionCard } from "@/components/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";
import { countBlockedInProject } from "@/lib/dependency-counts";

import { useGetDependencyGraph, type DependencyGraphResponse } from "../api/use-dependencies";

type Node = DependencyGraphResponse["nodes"][number];

/**
 * The project's dependency map. Stories are placed in columns by their
 * position in the chain (step 1 = nothing blocks it); each card lists what
 * it waits on, so direction is readable even when columns stack on a phone.
 * No graph library: plain layout, keyboard-reachable links.
 */
export const DependencyMap = ({ workspaceId, projectId }: { workspaceId: string; projectId?: string }) => {
  const { data, isLoading, isError, error, refetch } = useGetDependencyGraph({ workspaceId, projectId });

  return (
    <SectionCard
      id="dependency-map"
      title="Dependency map"
      description="Left to right: what has to happen first. Locked cards are waiting on unfinished work."
    >
      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-3" aria-busy="true" aria-label="Loading dependency map">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : isError || !data ? (
        <InlineError message={error?.message ?? "Could not load dependencies"} onRetry={() => refetch()} />
      ) : data.nodes.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No dependencies yet"
          description='Open a story and use "Add blocker" to record what it waits on. The Bottleneck Finder and Change Impact preview will use these links.'
        />
      ) : (
        <Layers data={data} workspaceId={workspaceId} />
      )}
    </SectionCard>
  );
};

function Layers({ data, workspaceId }: { data: DependencyGraphResponse; workspaceId: string }) {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const blockersOf = (id: string) => data.edges.filter((e) => e.blockedId === id).map((e) => byId.get(e.blockerId)!).filter(Boolean);
  const maxLayer = Math.max(...data.nodes.map((n) => n.layer));
  const layers = Array.from({ length: maxLayer + 1 }, (_, i) =>
    data.nodes.filter((n) => n.layer === i).sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name)),
  );
  const blocked = countBlockedInProject(data.nodes);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {data.nodes.length} linked {data.nodes.length === 1 ? "story" : "stories"}, {data.edges.length} {data.edges.length === 1 ? "link" : "links"},{" "}
        <span className={cn(blocked && "font-medium text-destructive")}>{blocked} blocked</span>.
      </p>
      <ol className="flex flex-col gap-3 md:flex-row md:items-stretch md:overflow-x-auto md:pb-2" aria-label="Dependency steps">
        {layers.map((nodes, i) => (
          <li key={i} className="flex min-w-0 flex-col gap-2 md:min-w-[220px] md:max-w-[260px] md:flex-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Step {i + 1}
              {i < layers.length - 1 && <ArrowRight className="hidden size-3.5 md:inline" aria-hidden />}
            </div>
            <ul className="flex flex-col gap-2">
              {nodes.map((n) => (
                <NodeCard key={n.id} node={n} blockers={blockersOf(n.id)} workspaceId={workspaceId} />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

function NodeCard({ node, blockers, workspaceId }: { node: Node; blockers: Node[]; workspaceId: string }) {
  return (
    <li
      className={cn(
        "rounded-md border bg-background p-2.5 text-sm",
        node.blocked && "border-destructive/40 bg-destructive/5",
        node.done && "opacity-70",
      )}
    >
      <div className="flex items-start gap-1.5">
        {node.done ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Finished" />
        ) : node.blocked ? (
          <Lock className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Blocked" />
        ) : null}
        <Link href={`/workspaces/${workspaceId}/tasks/${node.id}`} className="min-w-0 flex-1 font-medium hover:underline">
          {node.name}
        </Link>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {snakeCaseToTitleCase(node.status)}
        {node.outsideProject && node.projectName ? ` · ${node.projectName}` : ""}
      </p>
      {blockers.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Waits on:{" "}
          {blockers.map((b, i) => (
            <span key={b.id} className={cn(!b.done && "font-medium text-foreground")}>
              {b.name}
              {b.done ? " ✓" : ""}
              {i < blockers.length - 1 ? ", " : ""}
            </span>
          ))}
        </p>
      )}
    </li>
  );
}
