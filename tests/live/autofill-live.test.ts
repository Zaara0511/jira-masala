import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { autofillProviders } from "@/features/ai/server/provider";
import { resetAutofillState } from "@/features/ai/server/autofill";

import { call, emulator, seedMember, seedProject, seedUser, seedWorkspace } from "../support/api";

/**
 * Real-model checks, not part of `npm test`:
 *   npx vitest run -c vitest.live.config.ts            (everything)
 *   npx vitest run -c vitest.live.config.ts -t cancel  (one part)
 *
 * Uses GEMINI_API_KEY / GROQ_API_KEY from .env.local, read into the
 * environment only: never printed, logged or written. Skips a provider with
 * no key. Calls are spaced to stay under the free per-minute limits
 * (Groq gpt-oss-20b: 10 requests and 8K tokens a minute). Names are made up.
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
/** Pause before each call to a provider, in ms. */
const SPACING: Record<string, number> = { gemini: 6_000, groq: 13_000 };

function loadEnvLocal() {
  const file = path.resolve(__dirname, "../../.env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(GEMINI_API_KEY|GROQ_API_KEY|AI_AUTOFILL_GEMINI_MODEL|AI_AUTOFILL_GROQ_MODEL)\s*=\s*(.*?)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

loadEnvLocal();
const withKeys = Object.keys(KEYS).filter((p) => !!process.env[KEYS[p]]?.trim());

/** LIVE_IDEAS=1,4 re-checks only those ideas (1-based), to save quota. */
const PICK = process.env.LIVE_IDEAS?.split(",").map((n) => IDEAS[Number(n) - 1]).filter(Boolean);

const OUT = path.join(os.homedir(), "jira-masala-theme-review/autofill/live-results.json");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(withKeys.length === 0)(`real models (${withKeys.join(", ") || "none"})`, () => {
  const routed = globalThis.fetch;
  let calls = 0;
  let allowed = "";
  /** What happened to each real request: aborted mid-flight, or its status. */
  let requests: Array<{ host: string; startedAt: number; endedAt?: number; outcome?: string }> = [];
  const lastCall: Record<string, number> = {};
  const report: Record<string, unknown> = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  let ws = "";
  let session = "";
  let webId = "";

  /** Wait so this provider's calls stay under its per-minute limit. */
  async function pace(provider: string) {
    const wait = (lastCall[provider] ?? 0) + SPACING[provider] - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall[provider] = Date.now();
  }

  /** Only the provider's own log lines, which carry no idea, answer or key. */
  async function withLogs<T>(fn: () => Promise<T>) {
    const lines: string[] = [];
    const log = console.log;
    const info = console.info;
    const error = console.error;
    const keep = (orig: typeof console.log) => (...args: unknown[]) => {
      const s = args.map(String).join(" ");
      if (s.startsWith("[AI]")) lines.push(s.split(":")[0]);
      else orig(...args);
    };
    console.log = keep(log);
    console.info = keep(info);
    console.error = keep(error);
    try {
      return { value: await fn(), lines };
    } finally {
      console.log = log;
      console.info = info;
      console.error = error;
    }
  }

  beforeAll(() => {
    delete process.env.AI_PROVIDER;
    delete process.env.ALLOW_MOCK_AI;
    delete process.env.AI_CHAT_MODEL;
    process.env.AI_AUTOFILL_RATE_LIMIT = "1000";
    process.env.ALLOW_REAL_FETCH = "1";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.host === "appwrite.test") return routed(input, init);
      if (url.host !== allowed) throw new Error(`Blocked: ${url.host}`);
      calls++;
      const entry: (typeof requests)[number] = { host: url.host, startedAt: Date.now() };
      requests.push(entry);
      try {
        const res = await routed(input, init);
        entry.outcome = String(res.status);
        return res;
      } catch (e) {
        entry.outcome = (e as Error).name === "AbortError" ? "aborted" : "error";
        throw e;
      } finally {
        entry.endedAt = Date.now();
      }
    }) as typeof fetch;

    emulator.reset();
    const zara = seedUser("Zara Malik");
    const kabir = seedUser("Kabir Shah");
    const { workspace } = seedWorkspace("Northwind Studio", zara.user);
    ws = workspace.$id;
    session = zara.session;
    const kabirM = seedMember(ws, kabir.user, "MEMBER");
    emulator.collection("members").get(kabirM.$id)!.designation = "Frontend Developer";
    webId = seedProject(ws, "Customer Web App").$id;
    seedProject(ws, "Mobile App Launch");
    report.today = new Date().toISOString().slice(0, 10);
  });

  afterAll(() => {
    globalThis.fetch = routed;
    delete process.env.ALLOW_REAL_FETCH;
    delete process.env.AI_AUTOFILL_PROVIDERS;
    delete process.env.AI_PROVIDER;
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  });

  it("ideas: answers the 8 ideas, one call per idea per provider", async () => {
    for (const provider of withKeys) {
      process.env.AI_AUTOFILL_PROVIDERS = provider;
      allowed = HOSTS[provider];
      const [p] = autofillProviders();
      const rows: Array<Record<string, unknown>> = [];
      for (const idea of PICK ?? IDEAS) {
        resetAutofillState();
        await pace(provider);
        const before = calls;
        const started = Date.now();
        const { value: res, lines } = await withLogs(() =>
          call("/api/ai/autofill", {
            session,
            headers: { "x-timezone": "Asia/Kolkata" },
            json: { workspaceId: ws, idea, currentProjectId: webId, fresh: true },
          }),
        );
        rows.push({ idea, status: res.status, ms: Date.now() - started, calls: calls - before, log: lines, result: res.body?.data ?? res.body });
        expect(calls - before).toBeLessThanOrEqual(1);
      }
      report[PICK ? `${provider}-recheck` : provider] = { model: p?.modelId, rows };
      console.log(`provider=${provider} model=${p?.modelId} sources=${rows.map((r) => (r.result as { source?: string })?.source).join(",")}`);
    }
  }, 600_000);

  it("cancel: stops the real request when the user cancels", async () => {
    const app = (await import("@/server/app")).default;
    const results: Record<string, unknown> = {};
    for (const provider of withKeys) {
      process.env.AI_AUTOFILL_PROVIDERS = provider;
      allowed = HOSTS[provider];
      resetAutofillState();
      await pace(provider);
      requests = [];
      const controller = new AbortController();
      const abortAt = Date.now() + 150;
      setTimeout(() => controller.abort(), 150);
      const { value: res, lines } = await withLogs(async () =>
        app.request("http://localhost/api/ai/autofill", {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json", cookie: `cwa-jira-clone-session=${session}`, "x-timezone": "Asia/Kolkata" },
          body: JSON.stringify({
            workspaceId: ws,
            idea: "Build driver registration with OTP and document checks by Friday",
            currentProjectId: webId,
            fresh: true,
          }),
        }),
      );
      await sleep(50);
      const r = requests[0];
      results[provider] = { status: res.status, requests: requests.length, outcome: r?.outcome, stoppedMsAfterCancel: r?.endedAt ? r.endedAt - abortAt : null, log: lines };
      expect(res.status).toBe(499);
      expect(requests).toHaveLength(1);
      expect(r.outcome).toBe("aborted");
    }
    report.cancel = results;
    console.log(`cancel ${JSON.stringify(results)}`);
  }, 120_000);

  it.skipIf(!withKeys.includes("gemini"))("chat: the default Gemini model still uses the chat's tools", async () => {
    process.env.AI_PROVIDER = "gemini";
    allowed = HOSTS.gemini;
    await pace("gemini");
    requests = [];
    const started = Date.now();
    const { value: res, lines } = await withLogs(() =>
      call("/api/ai/chat", {
        session,
        headers: { "x-timezone": "Asia/Kolkata" },
        json: {
          workspaceId: ws,
          messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Which projects are in this workspace?" }] }],
        },
      }),
    );
    const chunks = String(res.body)
      .split("\n")
      .filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
      .map((l) => JSON.parse(l.slice(6)));
    const tools = chunks.filter((c) => c.type === "tool-output-available").map((c) => chunks.find((i) => i.type === "tool-input-available" && i.toolCallId === c.toolCallId)?.toolName);
    const text = chunks.filter((c) => c.type === "text-delta").map((c) => c.delta).join("");
    const errors = chunks.filter((c) => c.type === "error").map((c) => c.errorText);
    report.chat = {
      model: "default",
      status: res.status,
      modelCalls: requests.length,
      ms: Date.now() - started,
      tools,
      errors,
      namesBothProjects: text.includes("Customer Web App") && text.includes("Mobile App Launch"),
      log: lines,
    };
    console.log(`chat ${JSON.stringify(report.chat)}`);
    expect(errors).toEqual([]);
    expect(tools.length).toBeGreaterThan(0);
    expect(report.chat).toMatchObject({ namesBothProjects: true });
  }, 120_000);
});

describe.skipIf(withKeys.length > 0)("real models", () => {
  it("is skipped: no GEMINI_API_KEY or GROQ_API_KEY in .env.local", () => {
    console.log("No AI key found in .env.local: the real-model test was skipped.");
  });
});
