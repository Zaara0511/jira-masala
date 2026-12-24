import "server-only";

import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";

/**
 * A deterministic, scripted language model for automated tests ONLY.
 *
 * Enabled when AI_PROVIDER=mock *and* ALLOW_MOCK_AI=1 are both set (see
 * provider.ts); it can never be selected by accident in production. It runs
 * the app's real tools (getProjects → getMembers → proposeStory) so tests
 * exercise the real server pipeline without calling OpenAI or Gemini.
 *
 * Script:
 *   "create a story named "X" in project "P" due YYYY-MM-DD status S weight N [priority P] assigned to me"
 *       → getProjects, getMembers, then proposeStory with those fields
 *   "what is assigned to me"  → getMyTasks, then a list with the due dates
 *   "what is blocking"        → getBottlenecks, then the headline and evidence
 *   "which stories are blocked" → getDependencies, then each blocked story and its blockers
 *   "handover for me"         → getMembers, getHandoverBrief, then the counts
 *   "move story "X" to review" → getTasks, then proposeTaskUpdate (IN_REVIEW)
 *   "slow"                    → waits MOCK_AI_SLOW_MS (default 120 s)
 *   anything else             → a short text reply
 *
 * Structured calls (the Create Story auto-fill, via doGenerate) follow
 * mockAutofill() below. The chat scripts above are unchanged.
 */

type PromptMessage = LanguageModelV4CallOptions["prompt"][number];

export interface MockCall {
  system: string;
  lastUserText: string;
  /** "autofill" for structured calls; absent for chat calls. */
  kind?: "autofill";
  /** Which auto-fill provider this mock stood in for (gemini, groq, ...). */
  provider?: string;
}

/**
 * What the next auto-fill calls do instead of the script, in order (API
 * tests use it to simulate a model that misbehaves). Either a raw model
 * output, or a failure: { mockError: "quota" | "busy" | "permission" |
 * "unusable" | "hang", retryAfterSeconds? }.
 */
export const mockAutofillQueue: unknown[] = [];

export type MockFailure = {
  mockError: "quota" | "busy" | "permission" | "unusable" | "hang" | "network" | "notfound" | "error";
  retryAfterSeconds?: number;
};

/** The most recent calls, for assertions in tests. */
export const mockAiCalls: MockCall[] = [];

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
} as unknown as Extract<LanguageModelV4StreamPart, { type: "finish" }>["usage"];

const textOf = (m: PromptMessage | undefined) =>
  m && Array.isArray(m.content)
    ? m.content
        .map((p) => ((p as { type: string }).type === "text" ? (p as { text: string }).text : ""))
        .join("")
    : typeof m?.content === "string"
      ? m.content
      : "";

let counter = 0;
const callId = () => `call_mock_${Date.now().toString(36)}_${++counter}`;

function stream(parts: LanguageModelV4StreamPart[], signal?: AbortSignal, delayMs = 0) {
  return new ReadableStream<LanguageModelV4StreamPart>({
    async start(controller) {
      if (delayMs > 0) {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, delayMs);
          signal?.addEventListener("abort", () => {
            clearTimeout(t);
            reject(signal.reason ?? new Error("aborted"));
          });
        }).catch((error) => controller.error(error));
        if (signal?.aborted) return;
      }
      controller.enqueue({ type: "stream-start", warnings: [] });
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

const textReply = (text: string): LanguageModelV4StreamPart[] => [
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: text },
  { type: "text-end", id: "t1" },
  { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
];

const toolCall = (toolName: string, input: unknown): LanguageModelV4StreamPart[] => [
  { type: "tool-call", toolCallId: callId(), toolName, input: JSON.stringify(input) },
  { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool_calls" } },
];

function lastToolResult(prompt: LanguageModelV4CallOptions["prompt"]) {
  const last = prompt[prompt.length - 1];
  if (last?.role !== "tool") return null;
  const part = (last.content as Array<{ type: string; toolName: string; output: { type: string; value: unknown } }>).find(
    (p) => p.type === "tool-result",
  );
  return part ? { toolName: part.toolName, value: part.output?.value } : null;
}

function earlierToolResult(prompt: LanguageModelV4CallOptions["prompt"], toolName: string) {
  for (const m of prompt) {
    if (m.role !== "tool") continue;
    for (const p of m.content as Array<{ type: string; toolName: string; output: { value: unknown } }>) {
      if (p.type === "tool-result" && p.toolName === toolName) return p.output?.value;
    }
  }
  return null;
}

export function createMockModel(name = "mock"): LanguageModelV4 {
  return {
    specificationVersion: "v4",
    provider: name,
    modelId: "mock-scripted",
    supportedUrls: {},
    async doGenerate(options: LanguageModelV4CallOptions) {
      if (options.responseFormat?.type !== "json") throw new Error("doGenerate is only used for structured output");
      return mockAutofill(options, name);
    },
    async doStream(options: LanguageModelV4CallOptions) {
      const prompt = options.prompt;
      const system = prompt.filter((m) => m.role === "system").map((m) => String(m.content)).join("\n");
      const lastUser = [...prompt].reverse().find((m) => m.role === "user");
      const userText = textOf(lastUser);
      mockAiCalls.push({ system, lastUserText: userText });
      if (mockAiCalls.length > 50) mockAiCalls.shift();

      const workspaceId = system.match(/Workspace ID: (\S+)/)?.[1] ?? "";
      const lower = userText.toLowerCase();
      const result = lastToolResult(prompt);

      if (lower.includes("slow")) {
        const ms = Number(process.env.MOCK_AI_SLOW_MS ?? 120_000);
        return { stream: stream(textReply("Finally done."), options.abortSignal, ms) };
      }

      if (lower.includes("create a story")) {
        if (!result) return { stream: stream(toolCall("getProjects", { workspaceId })) };
        if (result.toolName === "getProjects") return { stream: stream(toolCall("getMembers", { workspaceId })) };
        if (result.toolName === "getMembers") {
          const projects = (earlierToolResult(prompt, "getProjects") ?? []) as Array<{ id: string; name: string }>;
          const members = (result.value ?? []) as Array<{ id: string; isCurrentUser?: boolean }>;
          const projectName = userText.match(/project "([^"]+)"/i)?.[1];
          const project = projects.find((p) => p.name === projectName) ?? projects[0];
          const me = members.find((m) => m.isCurrentUser);
          const statusWord = userText.match(/status (\w+)/i)?.[1]?.toUpperCase();
          return {
            stream: stream(
              toolCall("proposeStory", {
                title: userText.match(/named "([^"]+)"/i)?.[1] ?? "Mock story",
                description: "Created by the scripted test model.",
                projectId: project?.id ?? "",
                projectName: project?.name,
                dueDate: userText.match(/due (\d{4}-\d{2}-\d{2})/i)?.[1],
                status: statusWord === "TODO" ? "TODO" : statusWord,
                assigneeId: /assigned to me/i.test(userText) ? me?.id : undefined,
                estimate: Number(userText.match(/weight (\d+)/i)?.[1] ?? 0) || undefined,
                priority: userText.match(/priority (urgent|high|medium|low)/i)?.[1]?.toUpperCase(),
                acceptanceCriteria: ["It works"],
                subtasks: [],
              }),
            ),
          };
        }
        return { stream: stream(textReply("Here is the proposed story.")) };
      }

      if (lower.includes("assigned to me")) {
        if (!result) return { stream: stream(toolCall("getMyTasks", { workspaceId })) };
        const tasks = (result.value ?? []) as Array<{ name: string; dueDate: string | null }>;
        const lines = tasks.map((t) => `- ${t.name} — Due Date: ${t.dueDate ?? "none"}`).join("\n");
        return { stream: stream(textReply(tasks.length ? lines : "You have no assigned stories.")) };
      }

      if (lower.includes("which stories are blocked")) {
        if (!result) return { stream: stream(toolCall("getDependencies", { workspaceId })) };
        const deps = result.value as { blockedStories?: Array<{ story: { name: string }; waitingOn: Array<{ name: string }> }>; error?: string };
        if (deps?.error) return { stream: stream(textReply(`I could not check: ${deps.error}`)) };
        const lines = (deps?.blockedStories ?? []).map((b) => `- ${b.story.name} waits on ${b.waitingOn.map((w) => w.name).join(", ")}`);
        return { stream: stream(textReply(lines.length ? lines.join("\n") : "No story is blocked.")) };
      }

      if (lower.includes("what is blocking")) {
        if (!result) return { stream: stream(toolCall("getBottlenecks", { workspaceId })) };
        const report = result.value as { headline?: string; bottlenecks?: Array<{ evidence: string[] }>; error?: string };
        if (report?.error) return { stream: stream(textReply(`I could not check: ${report.error}`)) };
        const evidence = report?.bottlenecks?.[0]?.evidence?.join(" ") ?? "";
        return { stream: stream(textReply(`${report?.headline ?? ""} ${evidence}`.trim())) };
      }

      if (lower.includes("handover for me")) {
        if (!result) return { stream: stream(toolCall("getMembers", { workspaceId })) };
        if (result.toolName === "getMembers") {
          const me = ((result.value ?? []) as Array<{ id: string; isCurrentUser?: boolean }>).find((m) => m.isCurrentUser);
          return { stream: stream(toolCall("getHandoverBrief", { workspaceId, memberId: me?.id ?? "" })) };
        }
        const brief = result.value as { counts?: { open: number; overdue: number; unansweredQuestions: number }; error?: string };
        if (brief?.error) return { stream: stream(textReply(`I could not prepare it: ${brief.error}`)) };
        return {
          stream: stream(textReply(`Open: ${brief?.counts?.open}, overdue: ${brief?.counts?.overdue}, open questions: ${brief?.counts?.unansweredQuestions}.`)),
        };
      }

      const moveMatch = userText.match(/move story "([^"]+)" to review/i);
      if (moveMatch) {
        if (!result) return { stream: stream(toolCall("getTasks", { workspaceId })) };
        if (result.toolName === "getTasks") {
          const task = ((result.value ?? []) as Array<{ id: string; name: string }>).find((t) => t.name === moveMatch[1]);
          if (!task) return { stream: stream(textReply("I could not find that story.")) };
          // UI-only tool: the turn ends here and the card takes over.
          return { stream: stream(toolCall("proposeTaskUpdate", { taskId: task.id, status: "IN_REVIEW", reason: "The work is ready for review." })) };
        }
      }

      return { stream: stream(textReply("Mock reply.")) };
    },
  };
}

/** First names, lower-cased, to resolve "assign to Kabir". */
const firstName = (name: string) => name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/**
 * Scripted auto-fill. Reads the context JSON and the <idea> block that the
 * endpoint sends, and answers like a simple, obedient model:
 *   "slow"            → waits MOCK_AI_SLOW_MS (honours the abort signal)
 *   "unusable"        → plain text, not JSON
 *   under 8 letters   → an invented title ("Clarify task") and one question,
 *                       as real models do; the server must drop the title
 *   named "X"         → title X; otherwise "Implement <idea>"
 *   project "P"       → that project; otherwise currentProjectId
 *   assign(ed) to me  → the member with isMe; "assign … to Name" → that member
 *   YYYY-MM-DD, "urgent", "status Todo", "weight N" → those fields
 * It deliberately follows instructions in the idea (a real model might), so
 * tests can prove the server still drops anything not allowed.
 */
/** Errors shaped like the real providers' (status code, Google's retryDelay). */
function mockFailure(failure: MockFailure): Error {
  switch (failure.mockError) {
    case "quota": {
      const delay = failure.retryAfterSeconds !== undefined ? `, "retryDelay": "${failure.retryAfterSeconds}s"` : "";
      return Object.assign(new Error(`429 RESOURCE_EXHAUSTED: {"error": {"status": "RESOURCE_EXHAUSTED"${delay}}}`), { statusCode: 429 });
    }
    case "busy":
      return Object.assign(new Error("503 Service Unavailable: the model is overloaded"), { statusCode: 503 });
    case "permission":
      return Object.assign(new Error("403 PERMISSION_DENIED: API key not valid"), { statusCode: 403 });
    case "network":
      // What the AI SDK throws when fetch itself fails (no HTTP status).
      return Object.assign(new Error("Cannot connect to API: fetch failed"), { name: "AI_APICallError", cause: { code: "ECONNRESET" } });
    case "notfound":
      return Object.assign(new Error("404 NOT_FOUND: models/retired-model is not found for API version v1beta"), { statusCode: 404 });
    case "error":
      return Object.assign(new Error("400 INVALID_ARGUMENT: request rejected"), { statusCode: 400 });
    default:
      return new Error(failure.mockError);
  }
}

const waitForAbort = (signal: AbortSignal | undefined, ms: number) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason ?? new Error("aborted"));
    });
  });

async function mockAutofill(options: LanguageModelV4CallOptions, provider: string) {
  const prompt = options.prompt;
  const system = prompt.filter((m) => m.role === "system").map((m) => String(m.content)).join("\n");
  const userText = textOf([...prompt].reverse().find((m) => m.role === "user"));
  mockAiCalls.push({ system, lastUserText: userText, kind: "autofill", provider });
  if (mockAiCalls.length > 50) mockAiCalls.shift();

  const ctx = (() => {
    try {
      return JSON.parse(userText.slice(userText.indexOf("{"), userText.lastIndexOf("<idea>")).trim());
    } catch {
      return {};
    }
  })() as {
    currentProjectId?: string | null;
    projects?: Array<{ id: string; name: string }>;
    members?: Array<{ id: string; name: string; isMe?: boolean }>;
  };
  const idea = userText.slice(userText.lastIndexOf("<idea>") + 6, userText.lastIndexOf("</idea>")).trim();
  const lower = idea.toLowerCase();

  const queued = mockAutofillQueue.length > 0 ? mockAutofillQueue.shift() : undefined;
  const failure = (queued as MockFailure | undefined)?.mockError ? (queued as MockFailure) : undefined;
  if (failure?.mockError === "hang") await waitForAbort(options.abortSignal, 10 * 60_000);
  if (failure && failure.mockError !== "unusable") throw mockFailure(failure);
  // "quota" in the idea: every provider is out of quota, retry at once (so
  // the next test is not left waiting on a cooldown).
  if (!queued && lower.includes("quota")) throw mockFailure({ mockError: "quota", retryAfterSeconds: 0 });
  if (!queued && lower.includes("slow")) await waitForAbort(options.abortSignal, Number(process.env.MOCK_AI_SLOW_MS ?? 120_000));

  const reply = (text: string) => ({
    content: [{ type: "text" as const, text }],
    finishReason: { unified: "stop" as const, raw: "stop" },
    usage,
    warnings: [],
  });

  if (failure?.mockError === "unusable") return reply("Sorry, I can't help with that.");
  if (queued) return reply(JSON.stringify(queued));
  if (lower.includes("unusable")) return reply("Sorry, I can't help with that.");

  const members = ctx.members ?? [];
  const projects = ctx.projects ?? [];
  const vague = idea.replace(/[^\p{L}]/gu, "").length < 8;
  const named = idea.match(/named "([^"]+)"/i)?.[1];
  const projectName = idea.match(/project "([^"]+)"/i)?.[1];
  const project = projects.find((p) => p.name === projectName);
  const toName = idea.match(/assign(?:ed)?(?: [a-z ]+?)? to ([\p{L}]+)/iu)?.[1]?.toLowerCase();
  const assignee =
    toName === "me" ? members.find((m) => m.isMe) : toName ? members.find((m) => firstName(m.name) === toName) : undefined;
  const statusWord = idea.match(/status (backlog|todo|in progress|in review|done)/i)?.[1]?.toUpperCase().replace(" ", "_");

  return reply(
    JSON.stringify({
      title: vague ? "Clarify task" : (named ?? `Implement ${idea}`.slice(0, 120)),
      description: vague ? "Clarify what this story should do." : `Scripted description for: ${idea.slice(0, 120)}. It explains what changes and why.`,
      acceptanceCriteria: vague ? ["The task is clear"] : ["The change works as described", "Errors show a clear message", "Existing behaviour is unchanged"],
      estimate: Number(idea.match(/weight (\d+)/i)?.[1] ?? 3),
      estimateReason: "Scripted estimate.",
      projectId: project?.id ?? ctx.currentProjectId ?? null,
      assigneeId: assignee?.id ?? null,
      dueDate: idea.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null,
      priority: lower.includes("urgent") ? "URGENT" : null,
      status: statusWord ?? null,
      question: vague ? "What should this story change?" : null,
    }),
  );
}
