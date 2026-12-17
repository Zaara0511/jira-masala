import { describe, expect, it } from "vitest";

import { parseOrigin, PublicUrlError, resolvePublicOrigin, safeNextPath } from "@/lib/public-url";

describe("resolvePublicOrigin", () => {
  it("uses the configured app URL, reduced to its origin", () => {
    expect(resolvePublicOrigin({ configured: "https://jira-masala.onrender.com/", headers: {}, nodeEnv: "production" })).toBe("https://jira-masala.onrender.com");
    expect(resolvePublicOrigin({ configured: " https://app.example.com/some/path?x=1 ", headers: {}, nodeEnv: "production" })).toBe("https://app.example.com");
  });

  it("prefers the configured URL over request headers", () => {
    const origin = resolvePublicOrigin({
      configured: "https://jira-masala.onrender.com",
      headers: { host: "localhost:10000", forwardedProto: "https" },
      nodeEnv: "production",
    });
    expect(origin).toBe("https://jira-masala.onrender.com");
  });

  it("behind Render's proxy without a configured URL, uses the public host, not localhost:10000", () => {
    // What Render forwards: the public host in Host / X-Forwarded-Host and the
    // scheme in X-Forwarded-Proto; the app itself listens on localhost:10000.
    const origin = resolvePublicOrigin({
      configured: undefined,
      headers: { host: "jira-masala.onrender.com", forwardedHost: "jira-masala.onrender.com", forwardedProto: "https" },
      nodeEnv: "production",
    });
    expect(origin).toBe("https://jira-masala.onrender.com");
    expect(origin).not.toContain("localhost");
  });

  it("takes the first value of comma-separated forwarded headers", () => {
    expect(resolvePublicOrigin({ headers: { forwardedHost: "app.example.com, internal:10000", forwardedProto: "https, http" }, nodeEnv: "production" })).toBe("https://app.example.com");
  });

  it("ignores an invalid configured value and malformed hosts", () => {
    expect(resolvePublicOrigin({ configured: "not a url", headers: { host: "app.example.com" }, nodeEnv: "production" })).toBe("https://app.example.com");
    expect(resolvePublicOrigin({ configured: "javascript:alert(1)", headers: { host: "app.example.com" }, nodeEnv: "production" })).toBe("https://app.example.com");
    expect(() => resolvePublicOrigin({ headers: { host: "evil.com/path" }, nodeEnv: "production" })).toThrow(PublicUrlError);
  });

  it("works for local development", () => {
    expect(resolvePublicOrigin({ configured: "http://localhost:3000", headers: {}, nodeEnv: "development" })).toBe("http://localhost:3000");
    expect(resolvePublicOrigin({ headers: { host: "localhost:3001" }, nodeEnv: "development" })).toBe("http://localhost:3001");
    expect(resolvePublicOrigin({ headers: {}, nodeEnv: "development" })).toBe("http://localhost:3000");
  });

  it("in production with nothing to go on, fails with an actionable message instead of guessing a domain", () => {
    expect(() => resolvePublicOrigin({ headers: {}, nodeEnv: "production" })).toThrow(/Set NEXT_PUBLIC_APP_URL/);
  });

  it("parseOrigin rejects credentials and non-http schemes", () => {
    expect(parseOrigin("https://user:pass@app.example.com")).toBeNull();
    expect(parseOrigin("ftp://app.example.com")).toBeNull();
    expect(parseOrigin("")).toBeNull();
  });
});

describe("safeNextPath (open-redirect protection)", () => {
  it.each([
    ["/workspaces/abc", "/workspaces/abc"],
    ["/workspaces/abc/tasks?task-view=kanban#top", "/workspaces/abc/tasks?task-view=kanban#top"],
    ["/", "/"],
  ])("keeps the in-app path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "//evil.example/workspaces",
    "/\\evil.example",
    "/\\/evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "evil.example",
    "/workspaces\u0000",
    "/workspaces\r\nSet-Cookie: x=1",
    "/sign-in",
    "/sign-in?next=/x",
    "/sign-up",
    "/oauth?userId=1",
    "",
  ])("rejects %j", (input) => {
    expect(safeNextPath(input)).toBe("/");
  });

  it("keeps percent-encoded text as text (it cannot become a header or another host)", () => {
    // Encoded CR/LF stays encoded inside the path; it is not a redirect target change.
    expect(safeNextPath("/%0d%0aSet-Cookie:x")).toBe("/%0d%0aSet-Cookie:x");
  });

  it("rejects non-strings and very long values", () => {
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(["/a"])).toBe("/");
    expect(safeNextPath(`/${"a".repeat(3000)}`)).toBe("/");
  });
});
