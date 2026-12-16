"use client";

import { parseAsString, parseAsStringEnum, useQueryState } from "nuqs";
import { UserRoundSearch } from "lucide-react";

import { BottleneckPanel } from "@/features/insights/components/bottleneck-panel";
import { HandoverBrief } from "@/features/insights/components/handover-brief";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { useGetProjects } from "@/features/projects/api/use-get-projects";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { EmptyState, InlineError } from "@/components/inline-state";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ALL = "all";

export const InsightsClient = () => {
  const workspaceId = useWorkspaceId();
  const [tab, setTab] = useQueryState("view", parseAsStringEnum(["bottlenecks", "handover"]).withDefault("bottlenecks"));
  const [projectId, setProjectId] = useQueryState("project", parseAsString);
  const [memberId, setMemberId] = useQueryState("member", parseAsString);

  const projects = useGetProjects({ workspaceId });
  const members = useGetMembers({ workspaceId });

  const projectFilter = (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="insights-project">Project</Label>
      <Select value={projectId ?? ALL} onValueChange={(v) => setProjectId(v === ALL ? null : v)}>
        <SelectTrigger id="insights-project" className="w-full sm:w-60">
          <SelectValue placeholder="All projects" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All projects</SelectItem>
          {projects.data?.documents.map((p) => (
            <SelectItem key={p.$id} value={p.$id}>{p.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted-foreground">
          Evidence-based views of where work is stuck and what someone taking over needs to know. Nothing here changes your data.
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "bottlenecks" | "handover")}>
        <TabsList>
          <TabsTrigger value="bottlenecks">Bottlenecks</TabsTrigger>
          <TabsTrigger value="handover">Handover</TabsTrigger>
        </TabsList>

        <TabsContent value="bottlenecks" className="mt-4 space-y-4">
          {projectFilter}
          <BottleneckPanel key={projectId ?? ALL} workspaceId={workspaceId} projectId={projectId ?? undefined} limit={6} />
        </TabsContent>

        <TabsContent value="handover" className="mt-4 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="insights-member">Team member</Label>
              {members.isLoading ? (
                <Skeleton className="h-9 w-60" />
              ) : (
                <Select value={memberId ?? undefined} onValueChange={(v) => setMemberId(v)}>
                  <SelectTrigger id="insights-member" className="w-full sm:w-60">
                    <SelectValue placeholder="Choose a member" />
                  </SelectTrigger>
                  <SelectContent>
                    {members.data?.documents.map((m) => (
                      <SelectItem key={m.$id} value={m.$id}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {projectFilter}
          </div>
          {members.isError ? (
            <InlineError message="Could not load members" onRetry={() => members.refetch()} />
          ) : memberId ? (
            <HandoverBrief workspaceId={workspaceId} memberId={memberId} projectId={projectId ?? undefined} />
          ) : (
            <EmptyState
              icon={UserRoundSearch}
              title="Choose a team member"
              description="See their open work by urgency, what looks stuck, unanswered questions and recent discussion: everything a colleague needs to take over."
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
};
