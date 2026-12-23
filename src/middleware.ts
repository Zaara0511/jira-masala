import { NextResponse, type NextRequest } from "next/server";

import { AUTH_COOKIE } from "@/features/auth/constants";

/**
 * BUG-33: signed-out requests for protected pages are redirected on the
 * server (307) instead of returning 200 and redirecting in the browser.
 *
 * This checks only that a session cookie is present; whether the session is
 * still valid is verified by the pages and API as before. The API (/api/*)
 * is excluded because it answers with 401 JSON itself.
 */
const PUBLIC_PATHS = ["/sign-in", "/sign-up", "/oauth", "/privacy", "/terms"];

/**
 * Public by exact match only, never as a prefix. "/" is the public homepage:
 * signed-out visitors see it, signed-in users are sent on to their workspace
 * by the page itself (src/app/(home)/page.tsx).
 */
const PUBLIC_EXACT = ["/"];

export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_EXACT.includes(pathname) ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (!request.cookies.get(AUTH_COOKIE)?.value) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    // Bring the user back to the page they asked for after signing in.
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
    // Next.js turns a same-origin middleware redirect into a relative
    // Location header (asserted in tests/e2e/api-reliability.spec.ts), so
    // the server's internal host never reaches the browser here.
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Everything except the API, Next internals and static files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|txt|xml)$).*)"],
};
