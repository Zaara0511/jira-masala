import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { AUTH_COOKIE } from "@/features/auth/constants";
import { config, isPublicPath, middleware } from "@/middleware";

const request = (path: string, cookie?: string) => {
  const req = new NextRequest(new URL(path, "http://localhost:3000"));
  if (cookie) req.cookies.set(AUTH_COOKIE, cookie);
  return req;
};

const location = (res: Response) => res.headers.get("location");

describe("middleware: only the exact homepage path is newly public", () => {
  it("lets signed-out visitors (and expired sessions) through to /", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(location(middleware(request("/")))).toBeNull();
    expect(location(middleware(request("/?ref=x")))).toBeNull();
    expect(location(middleware(request("/", "expired-secret")))).toBeNull();
  });

  it.each([
    "/workspaces/abc",
    "/workspaces/create",
    "/demo",
    "/home",
    "/opengraph-image",
    "/index",
    "/x/",
    "/sign-inx",
  ])("still sends a signed-out visitor from %s to sign-in", (path) => {
    expect(isPublicPath(path)).toBe(false);
    const res = middleware(request(path));
    expect(res.status).toBe(307);
    expect(new URL(location(res)!).pathname.replace(/\/$/, "")).toBe("/sign-in");
    expect(new URL(location(res)!).searchParams.get("next")).toBe(path);
  });

  it("keeps the existing public pages", () => {
    for (const path of ["/sign-in", "/sign-up", "/oauth", "/privacy", "/terms"]) expect(isPublicPath(path)).toBe(true);
  });

  it("does not run on static image files, so the social preview PNG is public", () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    expect(pattern.test("/opengraph-image.png")).toBe(false);
    expect(pattern.test("/workspaces/abc")).toBe(true);
    expect(pattern.test("/opengraph-image")).toBe(true);
  });
});
