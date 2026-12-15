import { Query, type Databases, type Models } from "node-appwrite";

const env = () => ({
  db: process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID!,
  workspaces: process.env.NEXT_PUBLIC_APPWRITE_WORKSPACES_ID!,
  members: process.env.NEXT_PUBLIC_APPWRITE_MEMBERS_ID!,
  projects: process.env.NEXT_PUBLIC_APPWRITE_PROJECTS_ID!,
  tasks: process.env.NEXT_PUBLIC_APPWRITE_TASKS_ID!,
  comments: process.env.NEXT_PUBLIC_APPWRITE_COMMENTS_ID!,
  notifications: process.env.NEXT_PUBLIC_APPWRITE_NOTIFICATIONS_ID!,
});

type Doc = Models.Document & Record<string, unknown>;

async function listAll(databases: Databases, collectionId: string): Promise<Doc[]> {
  const out: Doc[] = [];
  let cursor: string | undefined;
  for (;;) {
    const queries = [Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await databases.listDocuments<Doc>(env().db, collectionId, queries);
    out.push(...page.documents);
    if (page.documents.length < 100) return out;
    cursor = page.documents[page.documents.length - 1].$id;
  }
}

export interface Orphans {
  members: Doc[];
  projects: Doc[];
  tasks: Doc[];
  comments: Doc[];
  notifications: Doc[];
}

/** Records whose parent workspace / project / story no longer exists. */
export async function findOrphans(databases: Databases): Promise<Orphans> {
  const e = env();
  const [workspaces, members, projects, tasks, comments, notifications] = await Promise.all([
    listAll(databases, e.workspaces),
    listAll(databases, e.members),
    listAll(databases, e.projects),
    listAll(databases, e.tasks),
    listAll(databases, e.comments),
    listAll(databases, e.notifications),
  ]);

  const workspaceIds = new Set(workspaces.map((w) => w.$id));
  const liveProjects = projects.filter((p) => workspaceIds.has(String(p.workspaceId)));
  const projectIds = new Set(liveProjects.map((p) => p.$id));
  const liveTasks = tasks.filter(
    (t) => workspaceIds.has(String(t.workspaceId)) && projectIds.has(String(t.projectId)),
  );
  const taskIds = new Set(liveTasks.map((t) => t.$id));

  return {
    members: members.filter((m) => !workspaceIds.has(String(m.workspaceId))),
    projects: projects.filter((p) => !projectIds.has(p.$id)),
    tasks: tasks.filter((t) => !taskIds.has(t.$id)),
    comments: comments.filter((c) => !taskIds.has(String(c.taskId))),
    notifications: notifications.filter((n) => !workspaceIds.has(String(n.workspaceId))),
  };
}

export async function deleteOrphans(databases: Databases, orphans: Orphans) {
  const e = env();
  const plan: Array<[string, Doc[]]> = [
    [e.comments, orphans.comments],
    [e.notifications, orphans.notifications],
    [e.tasks, orphans.tasks],
    [e.projects, orphans.projects],
    [e.members, orphans.members],
  ];
  let deleted = 0;
  for (const [collectionId, docs] of plan) {
    for (const doc of docs) {
      await databases.deleteDocument(e.db, collectionId, doc.$id);
      deleted++;
    }
  }
  return deleted;
}
