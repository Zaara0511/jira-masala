"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeftIcon, Check, CopyIcon, MoreVerticalIcon, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { useCurrentMember } from "@/features/members/api/use-current-member";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { MemberAvatar } from "@/features/members/components/member-avatar";
import { useDeleteMember } from "@/features/members/api/use-delete-member";
import { useUpdateMember } from "@/features/members/api/use-update-member";
import { EditDesignationModal } from "@/features/members/components/edit-designation-modal";
import { useGetWorkspace } from "@/features/workspaces/api/use-get-workspace";
import { useResetInviteCode } from "@/features/workspaces/api/use-reset-invite-code";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, InlineError } from "@/components/inline-state";
import { ResponsiveModal } from "@/components/responsive-modal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  canChangeWorkspaceRole,
  canRemoveWorkspaceMember,
  WORKSPACE_ROLE_DESCRIPTION,
  WORKSPACE_ROLE_LABEL,
  WorkspacePermission,
  WorkspaceRole,
} from "@/lib/rbac";
import { cn } from "@/lib/utils";

const ROLE_ORDER: WorkspaceRole[] = [WorkspaceRole.OWNER, WorkspaceRole.ADMIN, WorkspaceRole.MEMBER, WorkspaceRole.VIEWER];

const ROLE_BADGE: Record<WorkspaceRole, string> = {
  OWNER: "border-primary/40 bg-primary/10 text-primary",
  ADMIN: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
  MEMBER: "border-border bg-muted text-foreground",
  VIEWER: "border-dashed text-muted-foreground",
};

type PendingAction =
  | { kind: "role"; memberId: string; name: string; from: WorkspaceRole; to: WorkspaceRole }
  | { kind: "remove"; memberId: string; name: string; self: boolean }
  | { kind: "reset-invite" };

/**
 * Workspace members and roles. Every control shown is one the server will
 * accept for this user (same rules, src/lib/rbac.ts); the server still
 * checks every request.
 */
export const MembersList = () => {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const [editingMember, setEditingMember] = useState<{ $id: string; name: string; designation?: string } | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const { data, isLoading, isError, refetch } = useGetMembers({ workspaceId });
  const { data: me, role: myRole, can } = useCurrentMember({ workspaceId });
  const { mutate: deleteMember, isPending: isDeleting } = useDeleteMember();
  const { mutate: updateMember, isPending: isUpdating } = useUpdateMember();

  const canInvite = can(WorkspacePermission.INVITE_MEMBERS);
  const canChangeRoles = can(WorkspacePermission.CHANGE_ROLES);

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "role") {
      updateMember({ param: { memberId: pending.memberId }, json: { role: pending.to } }, { onSettled: () => setPending(null) });
    } else if (pending.kind === "remove") {
      deleteMember(
        { param: { memberId: pending.memberId } },
        {
          onSuccess: () => {
            if (pending.self) router.replace("/");
          },
          onSettled: () => setPending(null),
        },
      );
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="w-full border-none shadow-none">
        <EditDesignationModal member={editingMember} open={!!editingMember} onOpenChange={(open) => !open && setEditingMember(null)} />
        <PendingDialog pending={pending} onCancel={() => setPending(null)} onConfirm={confirm} busy={isDeleting || isUpdating} />

        <CardHeader className="flex flex-row flex-wrap items-center gap-x-4 gap-y-2 space-y-0 p-7">
          <Button asChild variant="secondary" size="sm">
            <Link href={`/workspaces/${workspaceId}`}>
              <ArrowLeftIcon className="mr-2 size-4" aria-hidden />
              Back
            </Link>
          </Button>
          <CardTitle className="text-xl font-bold">Members</CardTitle>
          {myRole && (
            <span className="ml-auto inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <ShieldCheck className="size-4" aria-hidden />
              Your role: <span className="font-medium text-foreground">{WORKSPACE_ROLE_LABEL[myRole]}</span>
            </span>
          )}
        </CardHeader>
        <CardContent className="px-7 pb-7">
          {isLoading && (
            <div className="space-y-3" aria-busy="true" aria-label="Loading members">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-2">
                  <Skeleton className="size-10 rounded-full" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-3 w-44" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {isError && <InlineError message="Could not load members" onRetry={() => refetch()} />}
          {!isLoading && !isError && data?.documents.length === 0 && <EmptyState title="No members yet" />}

          <ul className="divide-y" aria-label="Workspace members">
            {data?.documents.map((member) => {
              const role = member.role as WorkspaceRole;
              const isSelf = member.$id === me?.$id;
              const roleOptions = myRole
                ? ROLE_ORDER.filter((next) => next !== role && canChangeWorkspaceRole(myRole, role, next, isSelf))
                : [];
              const canRemove = isSelf || (myRole ? canRemoveWorkspaceMember(myRole, role) : false);
              return (
                <li key={member.$id} className="flex items-center gap-3 py-3">
                  <MemberAvatar className="size-10" fallbackClassName="text-lg" name={member.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="truncate text-sm font-medium">
                        {member.name}
                        {isSelf && <span className="text-muted-foreground"> (you)</span>}
                      </p>
                      <span className={cn("rounded border px-1.5 py-0.5 text-xs font-medium", ROLE_BADGE[role])}>{WORKSPACE_ROLE_LABEL[role]}</span>
                      {member.designation && <span className="rounded border px-1.5 py-0.5 text-xs text-muted-foreground">{member.designation}</span>}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="secondary" size="icon" aria-label={`Actions for ${member.name}`}>
                        <MoreVerticalIcon className="size-4 text-muted-foreground" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="bottom" align="end" className="w-60">
                      <DropdownMenuItem asChild className="font-medium">
                        <Link href={`/workspaces/${workspaceId}/insights?view=handover&member=${member.$id}`}>Prepare handover</Link>
                      </DropdownMenuItem>
                      {roleOptions.length > 0 && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel className="text-xs text-muted-foreground">Change role</DropdownMenuLabel>
                          {roleOptions.map((next) => (
                            <DropdownMenuItem
                              key={next}
                              disabled={isUpdating}
                              onClick={() => setPending({ kind: "role", memberId: member.$id, name: member.name, from: role, to: next })}
                            >
                              Make {WORKSPACE_ROLE_LABEL[next]}
                            </DropdownMenuItem>
                          ))}
                        </>
                      )}
                      {canChangeRoles && (
                        <DropdownMenuItem className="font-medium" onClick={() => setEditingMember(member)}>
                          Change designation
                        </DropdownMenuItem>
                      )}
                      {canRemove && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="font-medium text-destructive focus:text-destructive"
                            disabled={isDeleting}
                            onClick={() => setPending({ kind: "remove", memberId: member.$id, name: member.name, self: isSelf })}
                          >
                            {isSelf ? "Leave workspace" : `Remove ${member.name}`}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {canInvite && <InvitePanel workspaceId={workspaceId} onReset={() => setPending({ kind: "reset-invite" })} />}
      {pending?.kind === "reset-invite" && <ResetInviteDialog workspaceId={workspaceId} onDone={() => setPending(null)} />}

      <RolesExplainer />
    </div>
  );
};

function PendingDialog({ pending, onCancel, onConfirm, busy }: { pending: PendingAction | null; onCancel: () => void; onConfirm: () => void; busy: boolean }) {
  if (!pending || pending.kind === "reset-invite") return null;
  const title =
    pending.kind === "role"
      ? `Change ${pending.name}'s role to ${WORKSPACE_ROLE_LABEL[pending.to]}?`
      : pending.self
        ? "Leave workspace?"
        : `Remove ${pending.name}?`;
  const body =
    pending.kind === "role"
      ? `${WORKSPACE_ROLE_LABEL[pending.from]} → ${WORKSPACE_ROLE_LABEL[pending.to]}. ${WORKSPACE_ROLE_DESCRIPTION[pending.to]} The change applies to their next action.`
      : pending.self
        ? "You will lose access to this workspace until someone invites you again."
        : "They lose access immediately, including any open sessions. Their stories stay, shown as assigned to a former member.";
  return (
    <ResponsiveModal open onOpenChange={(open) => !open && onCancel()} title={title} description={body}>
      <Card className="h-full w-full border-none shadow-none">
        <CardContent className="space-y-4 p-7">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{body}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
            <Button variant={pending.kind === "remove" ? "destructive" : "primary"} onClick={onConfirm} disabled={busy}>
              {pending.kind === "role" ? "Change role" : pending.self ? "Leave" : "Remove"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </ResponsiveModal>
  );
}

function InvitePanel({ workspaceId, onReset }: { workspaceId: string; onReset: () => void }) {
  const { data: workspace } = useGetWorkspace({ workspaceId });
  const [copied, setCopied] = useState(false);
  const link = workspace?.inviteCode ? `${window.location.origin}/workspaces/${workspaceId}/join/${workspace.inviteCode}` : "";
  return (
    <Card className="w-full border-none shadow-none">
      <CardContent className="space-y-3 p-7">
        <h2 className="font-semibold">Invite members</h2>
        <p className="text-sm text-muted-foreground">Anyone with this link can join as a <span className="font-medium text-foreground">Member</span>. Change their role afterwards if needed.</p>
        <div className="flex items-center gap-2">
          <Input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
          <Button
            variant="secondary"
            size="icon"
            aria-label="Copy invite link"
            disabled={!link}
            onClick={async () => {
              await navigator.clipboard.writeText(link).catch(() => toast.error("Could not copy"));
              setCopied(true);
              toast.success("Invite link copied");
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="size-4" aria-hidden /> : <CopyIcon className="size-4" aria-hidden />}
          </Button>
        </div>
        <Button size="sm" variant="outline" onClick={onReset}>Reset invite link</Button>
      </CardContent>
    </Card>
  );
}

function ResetInviteDialog({ workspaceId, onDone }: { workspaceId: string; onDone: () => void }) {
  const { mutate, isPending } = useResetInviteCode();
  return (
    <ResponsiveModal open onOpenChange={(open) => !open && onDone()} title="Reset the invite link?">
      <Card className="h-full w-full border-none shadow-none">
        <CardContent className="space-y-4 p-7">
          <h2 className="text-lg font-semibold">Reset the invite link?</h2>
          <p className="text-sm text-muted-foreground">The current link stops working. People who already joined keep their access.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onDone} disabled={isPending}>Cancel</Button>
            <Button variant="destructive" disabled={isPending} onClick={() => mutate({ param: { workspaceId } }, { onSettled: onDone })}>Reset link</Button>
          </div>
        </CardContent>
      </Card>
    </ResponsiveModal>
  );
}

const MATRIX: Array<{ label: string; roles: WorkspaceRole[] }> = [
  { label: "See projects, stories and insights", roles: ["OWNER", "ADMIN", "MEMBER", "VIEWER"] },
  { label: "Create projects; work on stories; use the AI assistant", roles: ["OWNER", "ADMIN", "MEMBER"] },
  { label: "Edit settings; invite, remove and change members; delete projects", roles: ["OWNER", "ADMIN"] },
  { label: "Make or change owners; delete the workspace", roles: ["OWNER"] },
];

function RolesExplainer() {
  return (
    <Card className="w-full border-none shadow-none">
      <CardContent className="p-7">
        <details>
          <summary className="cursor-pointer font-semibold">What can each role do?</summary>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <caption className="sr-only">Workspace role permissions</caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className="py-2 pr-4 font-medium">Permission</th>
                  {ROLE_ORDER.map((r) => (
                    <th key={r} scope="col" className="px-2 py-2 text-center font-medium">{WORKSPACE_ROLE_LABEL[r]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MATRIX.map((row) => (
                  <tr key={row.label} className="border-b last:border-0">
                    <th scope="row" className="py-2 pr-4 font-normal">{row.label}</th>
                    {ROLE_ORDER.map((r) => (
                      <td key={r} className="px-2 py-2 text-center">
                        {row.roles.includes(r) ? <Check className="mx-auto size-4 text-emerald-600" aria-label="Yes" /> : <span className="text-muted-foreground" aria-label="No">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
              {ROLE_ORDER.map((r) => (
                <li key={r}><span className="font-medium text-foreground">{WORKSPACE_ROLE_LABEL[r]}:</span> {WORKSPACE_ROLE_DESCRIPTION[r]}</li>
              ))}
              <li>Project roles can raise or lower a member&apos;s access to one project (Project settings → Members).</li>
            </ul>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
