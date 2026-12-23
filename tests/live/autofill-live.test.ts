import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { getAIProvider } from "@/features/ai/server/provider";
import { resetAutofillRateLimit } from "@/features/ai/server/autofill";

import { call, emulator, seedMember, seedProject, seedUser, seedWorkspace } from "../support/api";

/**
 * The 8 ideas from the auto-fill brief, against the REAL model configured in
 * .env.local (AI_PROVIDER plus OPENAI_API_KEY or GEMINI_API_KEY). Skips when
 * there is no key. The key is read into the environment only; it is never
 * printed, logged or written anywhere. Names are made up.
 */

const IDEAS = [
  "Fix login bug",
  "Build driver registration with OTP and document checks by Friday",
  "Urgent: checkout crashes on iPhone, assign to me",
  "Make the homepage nicer",
  "Write the New Year email, 3 points, due 28 December",
  "Dark mode for settings page in Mobile App Launch",
  "login page pe forgot password add karo",
  "asdfgh",
];

function loadEnvLocal() {
  const file = path.resolve(__dirname, "../../.env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(AI_PROVIDER|OPENAI_API_KEY|GEMINI_API_KEY)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  if (!process.env.AI_PROVIDER) process.env.AI_PROVIDER = process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY ? "gemini" : "openai";
}

loadEnvLocal();
const provider = process.env.AI_PROVIDER;
const hasKey =
  (provider === "openai" && !!process.env.OPENAI_API_KEY?.trim()) || (provider === "gemini" && !!process.env.GEMINI_API_KEY?.trim());

describe.skipIf(!hasKey)(`auto-fill on the real model (${provider ?? "none"})`, () => {
  it("answers the 8 ideas with one call each", async () => {
    expect(provider).not.toBe("mock");
    delete process.env.ALLOW_MOCK_AI;
    const model = getAIProvider() as { provider: string; modelId: string };
    const hosts = provider === "gemini" ? ["generativelanguage.googleapis.com"] : ["api.openai.com"];

    // Allow only the provider's host; count calls and note which model answered.
    process.env.ALLOW_REAL_FETCH = "1";
    const routed = globalThis.fetch;
    let calls = 0;
    let answeredBy = "";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.host === "appwrite.test") return routed(input, init);
      if (!hosts.includes(url.host)) throw new Error(`Blocked: ${url.host}`);
      calls++;
      const res = await routed(input, init);
      const body = await res.clone().json().catch(() => null);
      answeredBy = body?.model ?? body?.modelVersion ?? answeredBy;
      return res;
    }) as typeof fetch;

    emulator.reset();
    const zara = seedUser("Zara Malik");
    const kabir = seedUser("Kabir Shah");
    const { workspace } = seedWorkspace("Northwind Studio", zara.user);
    const ws = workspace.$id;
    const kabirM = seedMember(ws, kabir.user, "MEMBER");
    emulator.collection("members").get(kabirM.$id)!.designation = "Frontend Developer";
    const web = seedProject(ws, "Customer Web App");
    seedProject(ws, "Mobile App Launch");

    const rows: Array<Record<string, unknown>> = [];
    try {
      for (const idea of IDEAS) {
        resetAutofillRateLimit();
        const before = calls;
        const started = Date.now();
        const res = await call("/api/ai/autofill", {
          session: zara.session,
          headers: { "x-timezone": "Asia/Kolkata" },
          json: { workspaceId: ws, idea, currentProjectId: web.$id },
        });
        rows.push({ idea, status: res.status, ms: Date.now() - started, calls: calls - before, result: res.body?.data ?? res.body });
        expect(calls - before).toBe(1);
      }
    } finally {
      globalThis.fetch = routed;
      delete process.env.ALLOW_REAL_FETCH;
    }

    const names = { [web.$id]: "Customer Web App" } as Record<string, string>;
    const report = { provider: model.provider, modelId: model.modelId, answeredBy, today: new Date().toISOString().slice(0, 10), rows, names };
    const out = path.join(os.homedir(), "jira-masala-theme-review/autofill/live-results.json");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
    console.log(`provider=${model.provider} model=${model.modelId} answeredBy=${answeredBy} → ${out}`);
  });
});

describe.skipIf(hasKey)("auto-fill on the real model", () => {
  it("is skipped: no AI key in .env.local", () => {
    console.log("No AI key found in .env.local: the real-model test was skipped.");
  });
});
