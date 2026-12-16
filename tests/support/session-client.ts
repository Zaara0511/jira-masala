import { Client, Databases } from "node-appwrite";

/** A session-scoped Databases client, built the same way sessionMiddleware builds it. */
export function createSessionClientForTest(session: string) {
  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!)
    .setSession(session);
  return new Databases(client);
}
