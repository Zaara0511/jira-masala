import "server-only";

import {
  Account,
  Client,
  Models,
  type Account as AccountType,
  type Databases as DatabasesType,
  type Storage as StorageType,
  type Users as UsersType,
} from "node-appwrite";

import { AppwriteException } from "node-appwrite";
import { deleteCookie, getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";

import { AUTH_COOKIE } from "@/features/auth/constants";
import { createAdminClientSync } from "@/lib/appwrite";

type AdditionalContext = {
  Variables: {
    account: AccountType;
    databases: DatabasesType;
    storage: StorageType;
    users: UsersType;
    user: Models.User<Models.Preferences>;
  };
};

/**
 * Identifies the signed-in user from their session, then gives the route
 * the server's API-key clients for all database and storage access (F2).
 * The session never touches data; routes enforce access themselves.
 */
export const sessionMiddleware = createMiddleware<AdditionalContext>(
  async (c, next) => {
    const client = new Client()
      .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
      .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!);

    const session = getCookie(c, AUTH_COOKIE);

    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    client.setSession(session);

    const account = new Account(client);

    let user: Models.User<Models.Preferences>;
    try {
      user = await account.get();
    } catch (error) {
      // An expired or revoked session is a 401, not a 500 (BUG-08).
      if (error instanceof AppwriteException && (error.code === 401 || error.code === 403)) {
        deleteCookie(c, AUTH_COOKIE, { path: "/" });
        return c.json({ error: "Unauthorized" }, 401);
      }
      throw error;
    }

    // Data access: the server API key only.
    const admin = createAdminClientSync();

    c.set("account", account);
    c.set("databases", admin.databases);
    c.set("storage", admin.storage);
    c.set("user", user);

    await next();
  },
);

