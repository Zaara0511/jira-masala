"use client";

import { useState } from "react";
import { Lock, Unlock } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EmptyState, InlineError } from "@/components/inline-state";
import { ResponsiveModal } from "@/components/responsive-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberAvatar } from "@/features/members/components/member-avatar";
import { client } from "@/lib/rpc";
import { readApiError } from "@/lib/api-error";
import { PROJECT_ROLE_DESCRIPTION, PROJECT_ROLE_LABEL, ProjectRole, WORKSPACE_ROLE_LABEL, type WorkspaceRole } from "@/lib/rbac";
import { cn } from "@/lib/utils";

import { useGetProjectMembers, useSetProjectRole, type ProjectMembersResponse } from "../api/use-project-members";

const INHERIT = "inherit";

const SOURCE_LABEL: Record<string, string> = {
  "workspace-admin": "Workspace admin: administers every project",
  project: "Set for this project",
  workspace: "From their workspace role",
  none: "No access (private project)",
};

/**
 * Who can do what in this project. A project role only changes access to
 * this project; it never changes the member's workspace role.
 */
export const ProjectMembersPanel = ({ projectId }: { projectId: string }) => {
  const { data, isLoading, isError, error, refetch } = useGetProjectMembers(projectId);
  const { mutate: setRole, isPending } = useSetProjectRole(projectId);
  const [confirmPrivate, setConfirmPrivate] = useState<boolean | null>(null);

  return (
    <Card className="w-full border-none shadow-none">
      <CardContent className="space-y-4 p-7">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">Project members</h2>
            <p className="text-sm text-muted-foreground">
              By default everyone gets their workspace role here. Set a project role to raise or lower one person&apos;s access to this project only.
            </p>
          </div>
          {data && (
            <span className={cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium", data.isPrivate ? "border-amber-400 text-amber-800 dark:text-amber-300" : "text-muted-foreground")}>
              {data.isPrivate ? <Lock className="size-3.5" aria-hidden /> : <Unlock className="size-3.5" aria-hidden />}
              {data.isPrivate ? "Private" : "Visible to the workspace"}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading project members">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : isError || !data ? (
          <InlineError message={error?.message ?? "Could not load project members"} onRetry={() => refetch()} />
        ) : data.members.length === 0 ? (
          <EmptyState title="No members" />
        ) : (
          <>
            <ul className="divide-y rounded-md border" aria-label="Project members">
              {data.members.map((m) => (
                <MemberRow key={m.memberId} member={m} canManage={data.canManage} busy={isPending} onChange={(role) => setRole({ memberId: m.memberId, role })} />
              ))}
            </ul>
            {data.canManage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 p-3 text-sm">
                <p className="text-muted-foreground">
                  {data.isPrivate
                    ? "Only workspace owners and admins, and people given a project role, can see this project."
                    : "Everyone in the workspace can see this project with their workspace role."}
                </p>
                <Button size="sm" variant="outline" onClick={() => setConfirmPrivate(!data.isPrivate)}>
                  {data.isPrivate ? "Make visible to workspace" : "Make private"}
                </Button>
              </div>
            )}
          </>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer font-medium">What can each project role do?</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {Object.values(ProjectRole).map((r) => (
              <li key={r}><span className="font-medium text-foreground">{PROJECT_ROLE_LABEL[r]}:</span> {PROJECT_ROLE_DESCRIPTION[r]}</li>
            ))}
          </ul>
        </details>
      </CardContent>
      {confirmPrivate !== null && <PrivacyDialog projectId={projectId} makePrivate={confirmPrivate} onDone={() => setConfirmPrivate(null)} />}
    </Card>
  );
};

function MemberRow({
  member,
  canManage,
  busy,
  onChange,
}: {
  member: ProjectMembersResponse["members"][number];
  canManage: boolean;
  busy: boolean;
  onChange: (role: ProjectRole | null) => void;
}) {
  const locked = member.source === "workspace-admin";
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <MemberAvatar className="size-8" name={member.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {member.name}{" "}
          <span className="text-xs font-normal text-muted-foreground">· {WORKSPACE_ROLE_LABEL[member.workspaceRole as WorkspaceRole]} in workspace</span>
        </p>
        <p className="text-xs text-muted-foreground">{SOURCE_LABEL[member.source]}</p>
      </div>
      {canManage && !locked ? (
        <Select
          value={member.explicitRole ?? INHERIT}
          disabled={busy}
          onValueChange={(v) => onChange(v === INHERIT ? null : (v as ProjectRole))}
        >
          <SelectTrigger className="h-8 w-48" aria-label={`Project role for ${member.name}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={INHERIT}>Workspace default</SelectItem>
            {Object.values(ProjectRole).map((r) => (
              <SelectItem key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className={cn("rounded border px-2 py-0.5 text-xs font-medium", !member.role && "border-dashed text-muted-foreground")}>
          {member.role ? PROJECT_ROLE_LABEL[member.role as ProjectRole] : "No access"}
        </span>
      )}
    </li>
  );
}

function PrivacyDialog({ projectId, makePrivate, onDone }: { projectId: string; makePrivate: boolean; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const title = makePrivate ? "Make this project private?" : "Make this project visible to the workspace?";
  const body = makePrivate
    ? "Members and viewers without a project role lose access straight away. Workspace owners and admins keep it. Stories, comments and links stay unchanged."
    : "Every workspace member gets their workspace role in this project again.";

  const save = async () => {
    setSaving(true);
    const response = await client.api.projects[":projectId"].$patch({
      param: { projectId },
      form: { isPrivate: makePrivate ? "true" : "false" },
    });
    setSaving(false);
    if (!response.ok) {
      toast.error(await readApiError(response as unknown as Response, "Could not change the project's visibility"));
      return;
    }
    toast.success(makePrivate ? "Project is now private" : "Project is visible to the workspace");
    queryClient.invalidateQueries({ queryKey: ["project-members", projectId] });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    onDone();
  };

  return (
    <ResponsiveModal open onOpenChange={(open) => !open && onDone()} title={title} description={body}>
      <Card className="h-full w-full border-none shadow-none">
        <CardContent className="space-y-4 p-7">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{body}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onDone} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{makePrivate ? "Make private" : "Make visible"}</Button>
          </div>
        </CardContent>
      </Card>
    </ResponsiveModal>
  );
}
