import { test as base, expect, type APIRequestContext, type BrowserContext } from "@playwright/test";

import { APP_URL, EMULATOR_URL } from "./e2e-env";

type Doc = Record<string, unknown> & { $id: string };

/** Talks to the emulator's test-only control endpoints. */
export class Emulator {
  constructor(private request: APIRequestContext) {}

  async reset() {
    await this.request.post(`${EMULATOR_URL}/__emulator/reset`);
  }

  async user(name: string, password = "password123") {
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`;
    const res = await this.request.post(`${EMULATOR_URL}/__emulator/user`, { data: { name, email, password } });
    return (await res.json()) as Doc & { name: string; email: string };
  }

  async session(userId: string) {
    const res = await this.request.post(`${EMULATOR_URL}/__emulator/session`, { data: { userId } });
    return ((await res.json()) as { secret: string }).secret;
  }

  async insert(collectionId: string, data: Record<string, unknown>, createdAt?: string) {
    const res = await this.request.post(`${EMULATOR_URL}/__emulator/insert`, { data: { collectionId, data, createdAt } });
    return (await res.json()) as Doc;
  }

  async update(collectionId: string, documentId: string, data: Record<string, unknown>) {
    await this.request.post(`${EMULATOR_URL}/__emulator/update`, { data: { collectionId, documentId, data } });
  }

  async files() {
    const res = await this.request.get(`${EMULATOR_URL}/__emulator/files`);
    return (await res.json()) as Array<{ $id: string; mimeType: string }>;
  }

  async all(collectionId: string) {
    const res = await this.request.get(`${EMULATOR_URL}/__emulator/collection/${collectionId}`);
    return (await res.json()) as Doc[];
  }

  /** Choose who "signs in at Google", and which hosts Appwrite accepts as redirect targets. */
  async oauthUser(userId: string | null, allowedHosts?: string[]) {
    await this.request.post(`${EMULATOR_URL}/__emulator/oauth-user`, { data: { userId, allowedHosts } });
  }

  async oauthRequests() {
    const res = await this.request.get(`${EMULATOR_URL}/__emulator/oauth-requests`);
    return (await res.json()) as Array<{ provider: string; success: string; failure: string }>;
  }

  async workspace(name: string, admin: Doc) {
    const workspace = await this.insert("workspaces", { name, userId: admin.$id, imageUrl: "", inviteCode: "ABC123" });
    const member = await this.insert("members", { workspaceId: workspace.$id, userId: admin.$id, role: "ADMIN" });
    return { workspace, member };
  }

  async project(workspaceId: string, name: string) {
    return this.insert("projects", { workspaceId, name, imageUrl: "" });
  }

  async task(input: { workspaceId: string; projectId: string; assigneeId: string; name: string; status?: string; dueDate?: string; weight?: number; position?: number }) {
    return this.insert("tasks", {
      status: "TODO",
      dueDate: "2030-01-01T00:00:00.000Z",
      position: 1000,
      ...input,
    });
  }
}

/** Sign the browser in by setting the session cookie for `userId`. */
export async function signIn(context: BrowserContext, emulator: Emulator, userId: string) {
  const secret = await emulator.session(userId);
  await context.addCookies([
    { name: "cwa-jira-clone-session", value: secret, url: APP_URL, httpOnly: true, sameSite: "Strict", secure: true },
  ]);
  return secret;
}

export const test = base.extend<{ emulator: Emulator }>({
  emulator: async ({ request }, use) => {
    const emulator = new Emulator(request);
    await emulator.reset();
    await use(emulator);
  },
});

export { expect };

/** Standard fixture: Alice (admin) with one workspace and one project. */
export async function seedAlice(emulator: Emulator, context: BrowserContext) {
  const alice = await emulator.user("Alice");
  const { workspace, member } = await emulator.workspace("QA Workspace", alice);
  const project = await emulator.project(workspace.$id, "Project A");
  await signIn(context, emulator, alice.$id);
  return { alice, workspace, member, project };
}
