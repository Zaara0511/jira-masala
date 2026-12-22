import { Query } from "node-appwrite";

import { createSessionClient } from "@/lib/appwrite";
import { DATABASE_ID, MEMBERS_ID, WORKSPACES_ID } from "@/config";
import { withInviteCodeFor } from "@/lib/server/invite-code";

export const getWorkspaces = async () => {
  const { databases, account } = await createSessionClient();

  const user = await account.get();

  const members = await databases.listDocuments(
    DATABASE_ID,
    MEMBERS_ID,
    [Query.equal("userId", user.$id)]
  );

  if (members.total === 0) {
    return { documents: [], total: 0 };
  }

  const workspaceIds = members.documents.map((member) => member.workspaceId);

  const workspaces = await databases.listDocuments(
    DATABASE_ID,
    WORKSPACES_ID,
    [
      Query.orderDesc("$createdAt"),
      Query.contains("$id", workspaceIds)
    ],
  );

  // G6: server-rendered data never carries invite codes for members who cannot invite.
  const memberByWorkspace = new Map(members.documents.map((m) => [m.workspaceId as string, m as unknown as { role?: string; userId: string }]));
  return {
    ...workspaces,
    documents: workspaces.documents.map((w) => withInviteCodeFor(w as typeof w & { inviteCode?: string; userId?: string }, memberByWorkspace.get(w.$id))),
  };
};
