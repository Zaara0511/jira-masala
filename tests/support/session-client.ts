import { Client, Databases } from "node-appwrite";

/**
 * A Databases client using a user's own session, as a browser or curl could
 * build against the public endpoint. Since F2 the app never does this, and
 * the emulator refuses it (tests/api/server-key-access.test.ts).
 */
export function createSessionClientForTest(session: string) {
  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!)
    .setSession(session);
  return new Databases(client);
}

/** The server's API-key Databases client, as sessionMiddleware now hands to routes and AI tools. */
export function createServerDatabasesForTest() {
  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!)
    .setKey(process.env.NEXT_APPWRITE_KEY!);
  return new Databases(client);
}
