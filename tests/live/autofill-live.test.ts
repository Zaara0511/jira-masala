import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { autofillProviders } from "@/features/ai/server/provider";
import { resetAutofillState } from "@/features/ai/server/autofill";

import { call, emulator, seedMember, seedProject, seedUser, seedWorkspace } from "../support/api";

/**
 * The 8 ideas from the auto-fill brief, on each REAL provider that has a key
 * in .env.local (GEMINI_API_KEY, GROQ_API_KEY), one call per idea per
 * provider, to compare quality and speed. Skips when there is no key. Keys
 * are read into the environment only; never printed, logged or written.
 * Names are made up.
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

const HOSTS: Record<string, string> = { gemini: "generativelanguage.googleapis.com", groq: "api.groq.com" };
const KEYS: Record<string, string> = { gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY" };

function loadEnvLocal() {
  const file = path.resolve(__dirname, "../../.env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(GEMINI_API_KEY|GROQ_API_KEY|AI_AUTOFILL_GEMINI_MODEL|AI_AUTOFILL_GROQ_MODEL)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

loadEnvLocal();
const withKeys = Object.keys(KEYS).filter((p) => !!process.env[KEYS[p]]?.trim());

describe.skipIf(withKeys.length === 0)(`auto-fill on real models (${withKeys.join(", ") || "none"})`, () => {
  it("answers the 8 ideas, one call per idea per provider", async () => {
    // Real providers only: never the scripted model.
    delete process.env.AI_PROVIDER;
    delete process.env.ALLOW_MOCK_AI;
    process.env.AI_AUTOFILL_RATE_LIMIT = "1000";
    process.env.ALLOW_REAL_FETCH = "1";
    const routed = globalThis.fetch;
    let calls = 0;
    let allowed = "";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.host === "appwrite.test") return routed(input, init);
      if (url.host !== allowed) throw new Error(`Blocked: ${url.host}`);
      calls++;
      return routed(input, init);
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

    const report: Record<string, unknown> = { today: new Date().toISOString().slice(0, 10) };
    try {
      for (const provider of withKeys) {
        process.env.AI_AUTOFILL_PROVIDERS = provider;
        allowed = HOSTS[provider];
        const [p] = autofillProviders();
        const rows: Array<Record<string, unknown>> = [];
        for (const idea of IDEAS) {
          resetAutofillState();
          const before = calls;
          const started = Date.now();
          const res = await call("/api/ai/autofill", {
            session: zara.session,
            headers: { "x-timezone": "Asia/Kolkata" },
            json: { workspaceId: ws, idea, currentProjectId: web.$id, fresh: true },
          });
          rows.push({ idea, status: res.status, ms: Date.now() - started, calls: calls - before, result: res.body?.data ?? res.body });
          expect(calls - before).toBeLessThanOrEqual(1);
        }
        report[provider] = { model: p?.modelId, rows };
        console.log(`provider=${provider} model=${p?.modelId} done`);
      }
    } finally {
      globalThis.fetch = routed;
      delete process.env.ALLOW_REAL_FETCH;
      delete process.env.AI_AUTOFILL_PROVIDERS;
    }
    const out = path.join(os.homedir(), "jira-masala-theme-review/autofill/live-results.json");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
  }, 300_000);
});

describe.skipIf(withKeys.length > 0)("auto-fill on real models", () => {
  it("is skipped: no GEMINI_API_KEY or GROQ_API_KEY in .env.local", () => {
    console.log("No AI key found in .env.local: the real-model test was skipped.");
  });
});
