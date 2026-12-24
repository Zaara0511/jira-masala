import { beforeEach } from "vitest";

import { missingSchemaFor } from "../emulator/feature-schema";
import { emulator } from "./emulator-instance";

export { emulator };

/**
 * Reset the emulator before every test in the calling file. Appwrite traffic
 * (http://appwrite.test) is routed to it by tests/support/setup-env.ts.
 */
export function useEmulator() {
  beforeEach(() => {
    emulator.reset();
    // A feature whose setting is missing has no schema either: any request
    // that touches its collections or attributes fails, as in Appwrite.
    emulator.missingSchema = missingSchemaFor(enabledFeatures());
  });
}

/** Optional features switched on by their settings in this test file. */
export function enabledFeatures(): string[] {
  return [
    ...(process.env.NEXT_PUBLIC_APPWRITE_SPRINTS_ID ? ["sprints"] : []),
    ...(process.env.NEXT_PUBLIC_APPWRITE_EPICS_ID ? ["epics"] : []),
  ];
}

// Imported lazily so env vars from setup-env.ts are applied first.
const getApp = async () => (await import("@/server/app")).default;

export interface CallOptions {
  method?: string;
  session?: string | null;
  json?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
}

export async function call(path: string, options: CallOptions = {}) {
  const app = await getApp();
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.session) headers.cookie = `cwa-jira-clone-session=${options.session}`;

  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }

  const res = await app.request(`http://localhost${path}`, {
    method: options.method ?? (body ? "POST" : "GET"),
    headers,
    body,
  });

  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // keep text
  }
  return { status: res.status, body: data as Record<string, any>, headers: res.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

// ── Seed helpers ──────────────────────────────────────────────────────────

export function seedUser(name: string) {
  const user = emulator.createUser({ name, email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com` });
  const session = emulator.createSessionFor(user.$id);
  return { user, session };
}

export function seedWorkspace(name: string, admin: { $id: string }) {
  const workspace = emulator.insert("workspaces", {
    name,
    userId: admin.$id,
    imageUrl: "",
    inviteCode: "ABC123",
  });
  const member = emulator.insert("members", {
    workspaceId: workspace.$id,
    userId: admin.$id,
    role: "ADMIN",
  });
  return { workspace, member };
}

export function seedMember(workspaceId: string, user: { $id: string }, role: "ADMIN" | "MEMBER" = "MEMBER") {
  return emulator.insert("members", { workspaceId, userId: user.$id, role });
}

export function seedProject(workspaceId: string, name = "Project") {
  return emulator.insert("projects", { workspaceId, name, imageUrl: "" });
}

export function seedTask(input: {
  workspaceId: string;
  projectId: string;
  assigneeId: string;
  name?: string;
  status?: string;
  dueDate?: string;
  weight?: number;
  position?: number;
}, opts: { createdAt?: Date } = {}) {
  return emulator.insert(
    "tasks",
    {
      name: input.name ?? "Task",
      status: input.status ?? "TODO",
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      assigneeId: input.assigneeId,
      dueDate: input.dueDate ?? "2030-01-01T00:00:00.000Z",
      position: input.position ?? 1000,
      ...(input.weight !== undefined ? { weight: input.weight } : {}),
    },
    opts,
  );
}

export function seedComment(task: { $id: string; [key: string]: unknown }, author: { $id: string; name: string }, content = "hello") {
  return emulator.insert("comments", {
    workspaceId: task.workspaceId,
    projectId: task.projectId,
    taskId: task.$id,
    authorId: author.$id,
    authorName: author.name,
    content,
    isEdited: false,
  });
}

/**
 * A common fixture: two workspaces A and B, Alice is admin of A, Bob is admin
 * of B, and each has one project and one task.
 */
export function seedTwoWorkspaces() {
  const alice = seedUser("Alice");
  const bob = seedUser("Bob");
  const a = seedWorkspace("Workspace A", alice.user);
  const b = seedWorkspace("Workspace B", bob.user);
  const projectA = seedProject(a.workspace.$id, "Project A");
  const projectB = seedProject(b.workspace.$id, "Project B");
  const taskA = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Task A" });
  const taskB = seedTask({ workspaceId: b.workspace.$id, projectId: projectB.$id, assigneeId: b.member.$id, name: "Task B" });
  return { alice, bob, a, b, projectA, projectB, taskA, taskB };
}
