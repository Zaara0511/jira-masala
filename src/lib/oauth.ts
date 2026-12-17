"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Account, Client, OAuthProvider } from "node-appwrite";

import { OAUTH_NEXT_COOKIE } from "@/features/auth/constants";
import { resolvePublicOrigin, safeNextPath } from "@/lib/public-url";

/**
 * Start a Google or GitHub sign-in through Appwrite.
 *
 * Appwrite needs absolute success and failure URLs. They are built from the
 * app's public origin (see src/lib/public-url.ts), never from the server's
 * internal address, and they must be on a host registered as a Web platform
 * in the Appwrite project.
 *
 * The page to return to (`next`) is validated and kept in a short-lived,
 * HTTP-only cookie rather than in the success URL, so it cannot be tampered
 * with on the way back and does not depend on how Appwrite merges query
 * strings.
 */
async function startOAuth(provider: OAuthProvider, next?: string | null) {
  const requestHeaders = await headers();
  const origin = resolvePublicOrigin({
    configured: process.env.NEXT_PUBLIC_APP_URL,
    headers: {
      host: requestHeaders.get("host"),
      forwardedHost: requestHeaders.get("x-forwarded-host"),
      forwardedProto: requestHeaders.get("x-forwarded-proto"),
    },
  });

  const destination = safeNextPath(next);
  const cookieStore = await cookies();
  if (destination !== "/") {
    cookieStore.set(OAUTH_NEXT_COOKIE, destination, {
      path: "/oauth",
      httpOnly: true,
      // Lax: the cookie must come back on the top-level redirect from Appwrite.
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      maxAge: 10 * 60,
    });
  } else {
    cookieStore.delete(OAUTH_NEXT_COOKIE);
  }

  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!);

  const redirectUrl = await new Account(client).createOAuth2Token(
    provider,
    `${origin}/oauth`,
    // A failed or cancelled sign-in lands on a page that explains it.
    `${origin}/sign-in?error=oauth`,
  );

  return redirect(redirectUrl);
}

export async function signUpWithGoogle(next?: string | null) {
  return startOAuth(OAuthProvider.Google, next);
}

export async function signUpWithGithub(next?: string | null) {
  return startOAuth(OAuthProvider.Github, next);
}
