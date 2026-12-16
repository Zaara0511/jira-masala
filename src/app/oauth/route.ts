import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { AUTH_COOKIE } from "@/features/auth/constants";

import { createAdminClient } from "@/lib/appwrite";

function getAppUrl(request: NextRequest): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }

  if (process.env.NODE_ENV !== "production") {
    return request.nextUrl.origin.replace(/\/+$/, "");
  }

  return "https://jira-masala.onrender.com";
}

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get("userId");
  const secret = request.nextUrl.searchParams.get("secret");

  const baseUrl = getAppUrl(request);

  if (!userId || !secret) {
    return NextResponse.redirect(`${baseUrl}/sign-in?error=oauth`);
  }

  // BUG-08: an invalid or expired OAuth token used to throw a 500 with an
  // empty body. Send the user back to sign-in with a readable error instead.
  let session;
  try {
    const { account } = await createAdminClient();
    session = await account.createSession(userId, secret);
  } catch (error) {
    console.warn("[oauth] Could not create session:", error instanceof Error ? error.message : error);
    return NextResponse.redirect(`${baseUrl}/sign-in?error=oauth`);
  }

  (await cookies()).set(AUTH_COOKIE, session.secret, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: true,
    maxAge: 60 * 60 * 24 * 30,
  });

  return NextResponse.redirect(`${baseUrl}/`);
}
