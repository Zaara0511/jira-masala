import "server-only";

import {
  Client,
  Account,
  Users,
  Databases,
  Storage,
} from "node-appwrite";
import { cookies } from "next/headers";

import { AUTH_COOKIE } from "@/features/auth/constants";

/**
 * Data access model (F2):
 * - The user's session is used ONLY to find out who is signed in
 *   (`account.get()`).
 * - Every database and storage call uses the server API key. The key
 *   bypasses Appwrite permissions, so every API route checks sign-in,
 *   membership, role and private-project access itself (src/lib/server/authz.ts).
 * - The key is read from NEXT_APPWRITE_KEY on the server only. It is never
 *   prefixed NEXT_PUBLIC_, and this module is `server-only`, so it cannot be
 *   bundled for the browser.
 */

const endpoint = () => process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!;
const project = () => process.env.NEXT_PUBLIC_APPWRITE_PROJECT!;

export class ServerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServerConfigError";
  }
}

/** The server API key, or a clear configuration error (never the key itself). */
export function serverApiKey(): string {
  const key = process.env.NEXT_APPWRITE_KEY;
  if (!key) throw new ServerConfigError("NEXT_APPWRITE_KEY is not set: the server cannot reach the database.");
  return key;
}

/** A client that identifies the signed-in user. It has no database or storage access. */
export async function createSessionClient() {
  const client = new Client().setEndpoint(endpoint()).setProject(project());

  const session = (await cookies()).get(AUTH_COOKIE);

  if (!session || !session.value) {
    throw new Error("Unauthorized");
  }

  client.setSession(session.value);

  return {
    get account() {
      return new Account(client);
    },
  };
};

/** The server's own client (API key): database, storage, users and session creation. */
export async function createAdminClient() {
  return createAdminClientSync();
};

export function createAdminClientSync() {
  const client = new Client().setEndpoint(endpoint()).setProject(project()).setKey(serverApiKey());

  return {
    get account() {
      return new Account(client);
    },
    get users() {
      return new Users(client);
    },
    get databases() {
      return new Databases(client);
    },
    get storage() {
      return new Storage(client);
    },
  };
}
