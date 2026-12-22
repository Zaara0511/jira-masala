import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { AUTH_COOKIE, OAUTH_NEXT_COOKIE } from "@/features/auth/constants";

import { createAdminClient } from "@/lib/appwrite";
import { safeNextPath } from "@/lib/public-url";
import { safeErrorSummary } from "@/lib/server/errors";

/**
 * OAuth callback: Appwrite sends the browser here with `userId` and
 * `secret` after Google/GitHub sign-in.
 *
 * Redirects use a *relative* Location. The request URL a route handler sees
 * behind a proxy is the server's internal address (on Render
 * `https://localhost:10000`); redirecting to it is what sent users to
 * localhost after signing in with Google.
 */

const noStore = {
  "Cache-Control": "no-store",
  // The callback URL carries a one-time secret: never leak it as a referrer.
  "Referrer-Policy": "no-referrer",
};

function relativeRedirect(location: string) {
  return new NextResponse(null, { status: 303, headers: { Location: location, ...noStore } });
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/**
 * The session cookie is SameSite=Strict. A cookie set during the redirect
 * chain that started at Appwrite/Google (a different site) is not sent on
 * the next redirect in that chain, so a plain 302 to "/" arrived without a
 * session and showed the sign-in page again. Finishing on this first-party
 * page makes the next navigation same-site, so the cookie is sent.
 */
function continuePage(destination: string) {
  const href = escapeHtml(destination);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="0;url=${href}">
<title>Signing you in… · Jira Masala</title>
</head>
<body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<p>Signing you in… <a href="${href}">Continue</a></p>
</body>
</html>`;
  return new NextResponse(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", ...noStore } });
}

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get("userId");
  const secret = request.nextUrl.searchParams.get("secret");
  const cookieStore = await cookies();
  const destination = safeNextPath(cookieStore.get(OAUTH_NEXT_COOKIE)?.value);
  cookieStore.delete({ name: OAUTH_NEXT_COOKIE, path: "/oauth" });

  if (!userId || !secret) {
    return relativeRedirect("/sign-in?error=oauth");
  }

  // BUG-08: an invalid or expired OAuth token used to throw a 500 with an
  // empty body. Send the user back to sign-in with a readable error instead.
  let session;
  try {
    const { account } = await createAdminClient();
    session = await account.createSession(userId, secret);
  } catch (error) {
    console.warn("[oauth] Could not create session:", safeErrorSummary(error));
    return relativeRedirect("/sign-in?error=oauth");
  }

  cookieStore.set(AUTH_COOKIE, session.secret, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: true,
    maxAge: 60 * 60 * 24 * 30,
  });

  return continuePage(destination);
}
