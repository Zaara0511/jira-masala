import { Hono } from "hono";
import { AppwriteException, ID } from "node-appwrite";
import { deleteCookie, setCookie } from "hono/cookie";
import { zValidator } from "@hono/zod-validator";

import { createAdminClient } from "@/lib/appwrite";
import { sessionMiddleware } from "@/lib/session-middleware";

import { AUTH_COOKIE } from "../constants";
import { loginSchema, registerSchema } from "../schemas";

const app = new Hono()
  .get(
    "/current",
    sessionMiddleware,
    (c) => {
      const user = c.get("user");

      return c.json({ data: user });
    }
  )
  .post(
    "/login",
    zValidator("json", loginSchema),
    async (c) => {
      const { email, password } = c.req.valid("json");

      const { account } = await createAdminClient();
      let session;
      try {
        session = await account.createEmailPasswordSession(email, password);
      } catch (error) {
        // The server key lacks sessions.write: a configuration error (500), not a wrong password.
        if (error instanceof AppwriteException && error.type === "general_unauthorized_scope") throw error;
        // BUG-08: a wrong password is a 401, not a 500.
        if (error instanceof AppwriteException && (error.code === 401 || error.code === 400)) {
          return c.json({ error: "Invalid email or password" }, 401);
        }
        if (error instanceof AppwriteException && error.code === 429) {
          return c.json({ error: "Too many attempts. Please wait and try again." }, 429);
        }
        throw error;
      }

      setCookie(c, AUTH_COOKIE, session.secret, {
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        maxAge: 60 * 60 * 24 * 30,
      });

      return c.json({ success: true });
    }
  )
  .post(
    "/register",
    zValidator("json", registerSchema),
    async (c) => {
      const { name, email, password } = c.req.valid("json");

      const { account } = await createAdminClient();
      try {
        await account.create(ID.unique(), email, password, name);
      } catch (error) {
        if (error instanceof AppwriteException && error.code === 409) {
          return c.json({ error: "An account with this email already exists" }, 409);
        }
        if (error instanceof AppwriteException && error.code === 400) {
          // Never echo Appwrite's own message; the form already checks the rules.
          return c.json({ error: "Invalid sign-up details. Use a valid email and a password of at least 8 characters." }, 400);
        }
        if (error instanceof AppwriteException && error.code === 429) {
          return c.json({ error: "Too many attempts. Please wait and try again." }, 429);
        }
        throw error;
      }

      const session = await account.createEmailPasswordSession(
        email,
        password,
      );

      setCookie(c, AUTH_COOKIE, session.secret, {
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        maxAge: 60 * 60 * 24 * 30,
      });

      return c.json({ success: true });
    }
  )
  .post("/logout", sessionMiddleware, async (c) => {
    const account = c.get("account");

    deleteCookie(c, AUTH_COOKIE, { path: "/" });
    try {
      await account.deleteSession("current");
    } catch (error) {
      // The session may already be gone; the cookie is cleared either way.
      if (!(error instanceof AppwriteException && (error.code === 401 || error.code === 404))) throw error;
    }

    return c.json({ success: true });
  });

export default app;
