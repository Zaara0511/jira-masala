"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { ArrowLeftIcon, MoreVerticalIcon } from "lucide-react";

import { MemberRole } from "@/features/members/types";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { MemberAvatar } from "@/features/members/components/member-avatar";
import { useDeleteMember } from "@/features/members/api/use-delete-member";
import { useUpdateMember } from "@/features/members/api/use-update-member";
import { EditDesignationModal } from "@/features/members/components/edit-designation-modal";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, InlineError } from "@/components/inline-state";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/hooks/use-confirm";
import { Separator } from "@/components/ui/separator";
import { DottedSeparator } from "@/components/dotted-separator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const MembersList = () => {
  const workspaceId = useWorkspaceId();
  const [editingMember, setEditingMember] = useState<{
    $id: string;
    name: string;
    designation?: string;
  } | null>(null);

  const router = useRouter();
  const [ConfirmRemoveDialog, confirmRemove] = useConfirm(
    "Remove member",
    "This member will be removed from the workspace. Their stories stay, but will show as assigned to a former member.",
    "destructive"
  );
  const [ConfirmLeaveDialog, confirmLeave] = useConfirm(
    "Leave workspace",
    "You will lose access to this workspace until someone invites you again.",
    "destructive"
  );

  const { data, isLoading, isError, refetch } = useGetMembers({ workspaceId });
  // BUG-21: admin-only actions are hidden from members; a member can only leave.
  const { data: me, isAdmin } = useCurrentMember({ workspaceId });
  const {
    mutate: deleteMember,
    isPending: isDeletingMember
  } = useDeleteMember();
  const {
    mutate: updateMember,
    isPending: isUpdatingMember
  } = useUpdateMember();

  const handleUpdateMember = (memberId: string, role: MemberRole) => {
    updateMember({
      json: { role },
      param: { memberId },
    });
  };

  const handleDeleteMember = async (memberId: string) => {
    const leaving = memberId === me?.$id;
    const ok = leaving ? await confirmLeave() : await confirmRemove();
    if (!ok) return;

    deleteMember({ param: { memberId } }, {
      onSuccess: () => {
        // Leaving: this workspace is no longer accessible, so go home.
        // Removing someone else: the hook refreshes the list in place.
        if (leaving) router.replace("/");
      },
    });
  }

  return (
    <Card className="w-full h-full border-none shadow-none">
      <ConfirmRemoveDialog />
      <ConfirmLeaveDialog />
      <EditDesignationModal
        member={editingMember}
        open={!!editingMember}
        onOpenChange={(open) => {
          if (!open) setEditingMember(null);
        }}
      />
      <CardHeader className="flex flex-row items-center gap-x-4 p-7 space-y-0">
        <Button asChild variant="secondary" size="sm">
          <Link href={`/workspaces/${workspaceId}`}>
            <ArrowLeftIcon className="size-4 mr-2" />
            Back
          </Link>
        </Button>
        <CardTitle className="text-xl font-bold">
          Members
        </CardTitle>
      </CardHeader>
      <div className="px-7">
        <DottedSeparator />
      </div>
      <CardContent className="p-7">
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
        {data?.documents.map((member, index) => (
          <Fragment key={member.$id}>
            <div className="flex items-center gap-2">
              <MemberAvatar
                className="size-10"
                fallbackClassName="text-lg"
                name={member.name}
              />
              <div className="flex flex-col">
                <div className="flex items-center gap-x-2 flex-wrap gap-y-1">
                  <p className="text-sm font-medium">{member.name}</p>
                  {member.role === MemberRole.ADMIN && (
                    <Badge variant="secondary" className="text-xs">
                      Admin
                    </Badge>
                  )}
                  {member.designation && (
                    <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                      {member.designation}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{member.email}</p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    className="ml-auto"
                    variant="secondary"
                    size="icon"
                    aria-label={`Actions for ${member.name}`}
                  >
                    <MoreVerticalIcon className="size-4 text-muted-foreground" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="bottom" align="end">
                  <DropdownMenuItem asChild className="font-medium">
                    <Link href={`/workspaces/${workspaceId}/insights?view=handover&member=${member.$id}`}>
                      Prepare handover
                    </Link>
                  </DropdownMenuItem>
                  {isAdmin && (
                  <>
                  <DropdownMenuItem
                    className="font-medium"
                    onClick={() => setEditingMember(member)}
                    disabled={isUpdatingMember}
                  >
                    Change Designation
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="font-medium"
                    onClick={() => handleUpdateMember(member.$id, MemberRole.ADMIN)}
                    disabled={isUpdatingMember}
                  >
                    Set as Administrator
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="font-medium"
                    onClick={() => handleUpdateMember(member.$id, MemberRole.MEMBER)}
                    disabled={isUpdatingMember}
                  >
                    Set as Member
                  </DropdownMenuItem>
                  </>
                  )}
                  {(isAdmin || member.$id === me?.$id) && (
                  <DropdownMenuItem
                    className="font-medium text-destructive focus:text-destructive"
                    onClick={() => handleDeleteMember(member.$id)}
                    disabled={isDeletingMember}
                  >
                    {member.$id === me?.$id ? "Leave workspace" : `Remove ${member.name}`}
                  </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {index < data.documents.length - 1 && (
              <Separator className="my-2.5" />
            )}
          </Fragment>
        ))}
      </CardContent>
    </Card>
  );
};
