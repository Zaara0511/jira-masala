import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generateInviteCode, inviteCodeMatches, withInviteCodeFor } from "@/lib/server/invite-code";

describe("invite codes", () => {
  it("are 6 characters from the same alphabet as before, and vary", () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateInviteCode()));
    for (const code of Array.from(codes)) expect(code).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(codes.size).toBeGreaterThan(195);
  });

  it("use node:crypto, not Math.random", () => {
    const spy = vi.spyOn(Math, "random");
    generateInviteCode();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("match exactly, case-sensitively, and never when no code is stored", () => {
    expect(inviteCodeMatches("AbC123", "AbC123")).toBe(true);
    expect(inviteCodeMatches("AbC123", "abc123")).toBe(false);
    expect(inviteCodeMatches("AbC123", "AbC12")).toBe(false);
    expect(inviteCodeMatches("AbC123", "AbC1234")).toBe(false);
    expect(inviteCodeMatches("", "")).toBe(false);
    expect(inviteCodeMatches(undefined, "x")).toBe(false);
    expect(inviteCodeMatches("AbC123", undefined)).toBe(false);
  });

  it("are shown only to members who can invite", () => {
    const ws = { inviteCode: "AbC123", userId: "creator" };
    expect(withInviteCodeFor(ws, { role: "OWNER", userId: "o" }).inviteCode).toBe("AbC123");
    expect(withInviteCodeFor(ws, { role: "ADMIN", userId: "a" }).inviteCode).toBe("AbC123");
    expect(withInviteCodeFor(ws, { role: "MEMBER", userId: "m" }).inviteCode).toBe("");
    expect(withInviteCodeFor(ws, { role: "VIEWER", userId: "v" }).inviteCode).toBe("");
    expect(withInviteCodeFor(ws, null).inviteCode).toBe("");
  });
});
