import { afterEach, describe, expect, it } from "vitest";
import { generateText, Output } from "ai";

import { quickFill } from "@/features/tasks/lib/quick-fill";
import { AUTOFILL_SYSTEM_PROMPT, autofillOutputSchema, classifyFailure } from "@/features/ai/server/autofill";
import { autofillProviders, DEFAULT_AUTOFILL_MODELS, geminiModel, getAIProvider, groqModel, GROQ_BASE_URL } from "@/features/ai/server/provider";

// Wednesday 23 December 2026.
const today = "2026-12-23";
const projects = [
  { id: "web", name: "Customer Web App" },
  { id: "mobile", name: "Mobile App" },
  { id: "launch", name: "Mobile App Launch" },
  { id: "ops", name: "Ops" },
];
const members = [
  { id: "zara", name: "Zara Malik", isMe: true },
  { id: "kabir", name: "Kabir Shah", isMe: false },
  { id: "kabir2", name: "Kabir Rao", isMe: false },
  { id: "anya", name: "Anya Iyer", isMe: false },
];
const qf = (idea: string) => quickFill({ idea, today, projects, members });

describe("Quick fill: due dates", () => {
  it.each([
    ["Fix the export, today", "2026-12-23"],
    ["Fix login, tomorrow", "2026-12-24"],
    ["Tomorrow: fix login", "2026-12-24"],
    ["Ship the export by Friday", "2026-12-25"],
    ["Ship the export due on wednesday", "2026-12-23"],
    ["Ship the export by Monday", "2026-12-28"],
    ["Ship the export before next week", "2027-01-01"],
    ["Close the books by end of month", "2026-12-31"],
    ["Close the books, end of the month", "2026-12-31"],
    ["Write the New Year email due 28 December", "2026-12-28"],
    ["Write the New Year email, 3 points, due 28 December", "2026-12-28"],
    ["Plan the retro until December 30th", "2026-12-30"],
    ["Plan the kickoff till 5 Jan", "2027-01-05"],
    ["Plan the kickoff (due 2027-01-05)", "2027-01-05"],
    ["Fix the quota banner, assign to me, urgent, 5 points, due 2031-01-02", "2031-01-02"],
    ["Report bhejna kal tak", "2026-12-24"],
    ["Kal tak report bhejna", "2026-12-24"],
    ["Report bhejna friday tak", "2026-12-25"],
    ["Report bhejna agle hafte tak", "2027-01-01"],
  ])("%s → %s", (idea, key) => {
    expect(qf(idea).dueDate).toBe(key);
  });

  it.each([
    ["Report bhejna, kal", "kal is yesterday or tomorrow"],
    ["Ship it by next Friday", "this coming Friday or the one after"],
    ["Ship it by Friday, due Monday", "two different dates"],
    ["Ship it due 05/06", "day/month order"],
    ["Ship it due 31 February", "not a real date"],
    ["Ship it due 2020-01-01", "in the past"],
    ["Show today's orders on the dashboard", "a word in the task"],
    ["Fix the Monday report email", "a word in the task"],
    ["Add a today button to the calendar", "a word in the task"],
    ["Fix bug where tasks due tomorrow are not highlighted", "describes the bug"],
    ["Send weekly digest every Friday", "a schedule, not a deadline"],
    ["Fix the export today", "not a separate part"],
    ["Ship it soon", "no date"],
    ["Plan it for March", "no day"],
  ])("leaves it empty for %s (%s)", (idea) => {
    expect(qf(idea).dueDate).toBeNull();
  });
});

describe("Quick fill: priority", () => {
  it.each([
    ["Urgent: checkout crashes", "URGENT"],
    ["Fix checkout asap", "URGENT"],
    ["Fix checkout, high priority", "HIGH"],
    ["Fix checkout, priority: low", "LOW"],
    ["Fix checkout (low-priority)", "LOW"],
    ["Fix login, urgent", "URGENT"],
    ["Login fix karo, urgent hai", "URGENT"],
  ])("%s → %s", (idea, value) => {
    expect(qf(idea).priority).toBe(value);
  });

  it.each(["Add a high resolution logo", "Low battery warning on Android", "Urgent: fix checkout, low priority", "Fix checkout", "Remove the urgent badge from cards", "Show high priority tasks first", "Sort urgent stories to the top"])("leaves it empty for %s", (idea) => {
    expect(qf(idea).priority).toBeNull();
  });
});

describe("Quick fill: points", () => {
  it.each([
    ["Write the email, 3 points", 3],
    ["Write the email (5 pts)", 5],
    ["Write the email, estimate 8", 8],
    ["Write the email estimate 8", 8],
    ["Write the email, 13 story points", 13],
    ["Write the email; 1 point", 1],
  ])("%s → %s", (idea, value) => {
    expect(qf(idea).estimate).toBe(value);
  });

  it.each(["Write the email, 4 points", "Write the email, 21 points", "Write the email, 3 points or 5 points", "Write 3 emails", "Write the email", "Users earn 5 points for every referral", "Show 3 points on the chart", "Give 2 points per review, assign to me"])(
    "leaves it empty for %s (off the scale, unclear or not stated)",
    (idea) => {
      expect(qf(idea).estimate).toBeNull();
    },
  );
});

describe("Quick fill: assignee", () => {
  it.each([
    ["Fix checkout, assign to me", "zara"],
    ["Fix checkout and assign it to me", "zara"],
    ["Checkout fix karo, mujhe assign karo", "zara"],
    ["Fix checkout, assign to Anya", "anya"],
    ["Fix checkout, assign to Kabir Shah", "kabir"],
    ["Checkout fix karo, Anya ko assign karo", "anya"],
    ["Fix checkout, assign to me, due Friday", "zara"],
  ])("%s → %s", (idea, id) => {
    expect(qf(idea).assigneeId).toBe(id);
  });

  it.each([
    ["Fix checkout, assign to Kabir", "two members called Kabir"],
    ["Fix checkout, assign to Priya", "no such member"],
    ["Fix checkout, assign to me and Anya", "two people"],
    ["Fix checkout for me", "not an assignment"],
    ["Kabir reported the checkout bug", "a name is not an assignment"],
  ])("leaves it empty for %s (%s)", (idea) => {
    expect(qf(idea).assigneeId).toBeNull();
  });
});

describe("Quick fill: project", () => {
  it.each([
    ["Dark mode for settings in Customer Web App", "web"],
    ["Dark mode for settings in Mobile App Launch", "launch"],
    ["Push notifications for the mobile app", "mobile"],
  ])("%s → %s", (idea, id) => {
    expect(qf(idea).projectId).toBe(id);
  });

  it.each([
    ["Sync Customer Web App with Mobile App", "two projects"],
    ["Fix the opsec checklist", "only part of a word"],
    ["Fix the checkout", "no project"],
  ])("leaves it empty for %s (%s)", (idea) => {
    expect(qf(idea).projectId).toBeNull();
  });
});

describe("Quick fill: title", () => {
  it.each([
    ["Fix login bug", "Fix login bug"],
    ["Urgent: checkout crashes on iPhone, assign to me", "Checkout crashes on iPhone"],
    ["Build driver registration with OTP and document checks by Friday", "Build driver registration with OTP and document checks"],
    ["Write the New Year email, 3 points, due 28 December", "Write the New Year email"],
    ["Dark mode for settings page in Mobile App Launch", "Dark mode for settings page"],
    ["add export to csv. It should include all columns.", "Add export to csv"],
    ["  fix   the   flaky   test  ", "Fix the flaky test"],
    ["Show today's orders on the dashboard", "Show today's orders on the dashboard"],
    ["Users earn 5 points for every referral", "Users earn 5 points for every referral"],
    ["Fix the Monday report email", "Fix the Monday report email"],
    ["Add a today button to the calendar", "Add a today button to the calendar"],
    ["Fix bug where tasks due tomorrow are not highlighted", "Fix bug where tasks due tomorrow are not highlighted"],
    ["Send weekly digest every Friday", "Send weekly digest every Friday"],
    ["Remove the urgent badge from cards", "Remove the urgent badge from cards"],
    ["Fix login, tomorrow", "Fix login"],
    ["Fix checkout (3 points)", "Fix checkout"],
    ["Login fix karo, urgent hai", "Login fix karo"],
    ["Kal tak report bhejna", "Report bhejna"],
  ])("%s → %s", (idea, title) => {
    expect(qf(idea).title).toBe(title);
  });

  it("is under 80 characters, cut at a word", () => {
    const title = qf(`Build ${"a very long feature name ".repeat(10)}`).title!;
    expect(title.length).toBeLessThanOrEqual(80);
    expect(title.endsWith("…")).toBe(true);
  });

  it.each(["asdfgh", "?!", "Urgent"])("gives no title for %s (fewer than two words)", (idea) => {
    expect(qf(idea).title).toBeNull();
  });

  it("never writes a description, criteria or an estimate the text does not state", () => {
    const result = qf("Build driver registration with OTP and document checks by Friday") as unknown as Record<string, unknown>;
    expect(Object.keys(result).sort()).toEqual(["assigneeId", "dueDate", "estimate", "priority", "projectId", "title"]);
    expect(result.estimate).toBeNull();
  });

  it("sets nothing from ordinary words in the task", () => {
    for (const idea of [
      "Show today's orders on the dashboard",
      "Users earn 5 points for every referral",
      "Fix the Monday report email",
      "Add a today button to the calendar",
      "Fix bug where tasks due tomorrow are not highlighted",
      "Send weekly digest every Friday",
      "Remove the urgent badge from cards",
    ]) {
      expect(qf(idea), idea).toMatchObject({ dueDate: null, estimate: null, priority: null, title: idea });
    }
  });

  it("is the same on repeated calls (no hidden state)", () => {
    expect(qf("Fix checkout, assign to me")).toEqual(qf("Fix checkout, assign to me"));
    expect(qf("Fix checkout, assign to me").assigneeId).toBe("zara");
  });
});

describe("classifyFailure", () => {
  it("tells quota, busy, permission, unusable and other failures apart", () => {
    expect(classifyFailure(Object.assign(new Error('429 RESOURCE_EXHAUSTED: {"retryDelay": "37s"}'), { statusCode: 429 }))).toEqual({ outcome: "quota", retryAfterMs: 37_000 });
    expect(classifyFailure(Object.assign(new Error("Too Many Requests"), { statusCode: 429, responseHeaders: { "retry-after": "12" } }))).toEqual({ outcome: "quota", retryAfterMs: 12_000 });
    expect(classifyFailure(Object.assign(new Error("Too Many Requests"), { statusCode: 429 }))).toEqual({ outcome: "quota", retryAfterMs: undefined });
    expect(classifyFailure(Object.assign(new Error("overloaded"), { statusCode: 503 })).outcome).toBe("busy");
    expect(classifyFailure(Object.assign(new Error("Forbidden"), { statusCode: 403 })).outcome).toBe("permission");
    expect(classifyFailure(Object.assign(new Error("Invalid API key"), { statusCode: 401 })).outcome).toBe("permission");
    expect(classifyFailure(Object.assign(new Error("x"), { name: "AI_LoadAPIKeyError" })).outcome).toBe("permission");
    expect(classifyFailure(Object.assign(new Error("bad schema"), { statusCode: 400 })).outcome).toBe("error");
    expect(classifyFailure(Object.assign(new Error("models/gemini-1.0 is not found"), { statusCode: 404 })).outcome).toBe("model_missing");
    expect(classifyFailure(Object.assign(new Error("Cannot connect to API: fetch failed"), { name: "AI_APICallError" })).outcome).toBe("network");
    expect(classifyFailure(new TypeError("fetch failed")).outcome).toBe("network");
    expect(classifyFailure(Object.assign(new Error("getaddrinfo ENOTFOUND api.groq.com"), { code: "ENOTFOUND" })).outcome).toBe("network");
    expect(classifyFailure(new Error("something odd")).outcome).toBe("error");
  });
});

describe("auto-fill provider settings", () => {
  const saved = { ...process.env };
  afterEach(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  const clear = () => {
    for (const k of ["AI_PROVIDER", "ALLOW_MOCK_AI", "GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", "AI_AUTOFILL_PROVIDERS", "AI_AUTOFILL_GEMINI_MODEL", "AI_AUTOFILL_GROQ_MODEL", "AI_CHAT_MODEL"]) delete process.env[k];
  };

  it("tries Gemini then Groq by default, skipping any without a key", () => {
    clear();
    expect(autofillProviders()).toEqual([]);
    process.env.GROQ_API_KEY = "test-only";
    expect(autofillProviders().map((p) => [p.name, p.modelId])).toEqual([["groq", "openai/gpt-oss-20b"]]);
    process.env.GEMINI_API_KEY = "test-only";
    expect(autofillProviders().map((p) => [p.name, p.modelId])).toEqual([["gemini", "gemini-3.5-flash-lite"], ["groq", "openai/gpt-oss-20b"]]);
    // OpenAI is only used when listed.
    process.env.OPENAI_API_KEY = "test-only";
    expect(autofillProviders().map((p) => p.name)).toEqual(["gemini", "groq"]);
  });

  it("uses gemini-3.5-flash-lite for the Gemini chat unless AI_CHAT_MODEL says otherwise", () => {
    clear();
    process.env.GEMINI_API_KEY = "test-only";
    process.env.AI_PROVIDER = "gemini";
    expect((getAIProvider() as { modelId: string }).modelId).toBe("gemini-3.5-flash-lite");
    process.env.AI_CHAT_MODEL = "gemini-3.6-flash";
    expect((getAIProvider() as { modelId: string }).modelId).toBe("gemini-3.6-flash");
    delete process.env.AI_CHAT_MODEL;
  });

  it("tells the model to fill short but clear ideas, and to ask only when there is no clear task", () => {
    expect(AUTOFILL_SYSTEM_PROMPT).toContain('If the idea says "N points", use N.');
    expect(AUTOFILL_SYSTEM_PROMPT).toMatch(/short but clear[^]*"Fix login bug"[^]*title, a short description, acceptanceCriteria and an estimate/);
    expect(AUTOFILL_SYSTEM_PROMPT).toMatch(/"Fix login bug"[^]*may also ask ONE short question/);
    expect(AUTOFILL_SYSTEM_PROMPT).toMatch(/no clear task[^]*make the homepage nicer[^]*only a title and ONE short question/);
    expect(AUTOFILL_SYSTEM_PROMPT).not.toContain("is too vague: give only a title");
  });

  it("follows AI_AUTOFILL_PROVIDERS and the per-provider model settings", () => {
    clear();
    process.env.GEMINI_API_KEY = process.env.GROQ_API_KEY = process.env.OPENAI_API_KEY = "test-only";
    process.env.AI_AUTOFILL_PROVIDERS = "groq, openai, nonsense, groq";
    process.env.AI_AUTOFILL_GROQ_MODEL = "openai/gpt-oss-120b";
    expect(autofillProviders().map((p) => [p.name, p.modelId])).toEqual([["groq", "openai/gpt-oss-120b"], ["openai", DEFAULT_AUTOFILL_MODELS.openai]]);
  });
});

/** The request each provider would get (captured, never sent). */
async function capture(model: "groq" | "gemini") {
  let url = "";
  let body: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const fetch = (async (u: unknown, init?: RequestInit) => {
    url = String(u);
    body = JSON.parse(String(init?.body));
    throw new Error("captured");
  }) as typeof globalThis.fetch;
  const m = model === "groq" ? groqModel(DEFAULT_AUTOFILL_MODELS.groq, { fetch, apiKey: "test-only" }) : geminiModel(DEFAULT_AUTOFILL_MODELS.gemini, { fetch, apiKey: "test-only" });
  await generateText({ model: m, prompt: "x", output: Output.object({ schema: autofillOutputSchema, name: "story" }), maxRetries: 0 }).catch(() => {});
  return { url, body };
}

describe("provider requests", () => {
  it("Groq: Chat Completions at Groq's base URL with a strict JSON schema", async () => {
    const { url, body } = await capture("groq");
    expect(url).toBe(`${GROQ_BASE_URL}/chat/completions`);
    expect(body.model).toBe("openai/gpt-oss-20b");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    const schema = body.response_format.json_schema.schema;
    expect(schema.additionalProperties).toBe(false);
    expect([...schema.required].sort()).toEqual(Object.keys(autofillOutputSchema.shape).sort());
  });

  it("Gemini: gemini-3.5-flash-lite with a JSON response schema", async () => {
    const { url, body } = await capture("gemini");
    expect(url).toContain("/models/gemini-3.5-flash-lite:generateContent");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema ?? body.generationConfig.responseJsonSchema).toBeTruthy();
  });

  it("Gemini: a 429 keeps Google's retry delay and is not retried", async () => {
    let calls = 0;
    const fetch = (async () => {
      calls++;
      return new Response('{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"41s"}]}}', { status: 429 });
    }) as unknown as typeof globalThis.fetch;
    const error = await generateText({ model: geminiModel("gemini-3.5-flash-lite", { fetch, apiKey: "test-only" }), prompt: "x", maxRetries: 0 }).catch((e) => e);
    expect(calls).toBe(1);
    expect(classifyFailure(error)).toEqual({ outcome: "quota", retryAfterMs: 41_000 });
  });
});
