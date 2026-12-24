import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { streamText, convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessageChunk } from "ai";
import { getAIProvider } from "./provider";
import { getAITools } from "./tools";
import autofill from "./autofill";
import { sessionMiddleware } from "@/lib/session-middleware";
import { PROJECTS_ID, TASKS_ID } from "@/config";
import { todayKey } from "@/lib/dates";
import { hiddenProjectIds, loadAccess, requireWorkspacePermission } from "@/lib/server/authz";
import { WorkspacePermission } from "@/lib/rbac";
import { getDocumentOrNull } from "@/lib/server/documents";
import { badRequest, safeErrorSummary } from "@/lib/server/errors";
import { getRequestTimeZone } from "@/lib/server/timezone";
import type { Project } from "@/features/projects/types";
import type { Task } from "@/features/tasks/types";

/** Messages older than this are not sent to the model (latency and cost). */
const MAX_HISTORY_MESSAGES = 20;
/**
 * BUG-14: fail with a clear error instead of spinning forever. Overridable
 * through the environment (the tests use a short first-chunk timeout).
 */
const aiTimeout = () => ({
  totalMs: Number(process.env.AI_TOTAL_TIMEOUT_MS ?? 90_000),
  stepMs: Number(process.env.AI_STEP_TIMEOUT_MS ?? 45_000),
  firstChunkMs: Number(process.env.AI_FIRST_CHUNK_TIMEOUT_MS ?? 30_000),
});

const hasText = (message: unknown) => {
  const parts = (message as { parts?: Array<{ type?: string; text?: string }> })?.parts;
  return Array.isArray(parts) && parts.some((p) => p.type === "text" && !!p.text?.trim());
};

/**
 * History arrives from the browser and cannot be trusted as data: it may
 * hold tool results fetched under permissions the user has since lost, or
 * be fabricated. Earlier tool calls and results are dropped, so the model
 * only sees text and must re-fetch through tools, which re-check access now.
 */
export function sanitizeHistory(messages: unknown[]): unknown[] {
  return messages
    .map((m) => {
      const msg = m as { parts?: Array<{ type?: string }> };
      if (!Array.isArray(msg.parts)) return m;
      return { ...msg, parts: msg.parts.filter((p) => p.type === "text") };
    })
    .filter((m) => {
      const parts = (m as { parts?: unknown[] }).parts;
      return !Array.isArray(parts) || parts.length > 0;
    });
}

const app = new Hono()
  // Create Story auto-fill: one structured call, no tools (see autofill.ts).
  .route("/autofill", autofill)
  .post(
    "/chat",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        messages: z.array(z.any()).min(1, "At least one message is required"),
        workspaceId: z.string().min(1, "workspaceId is required"),
        projectId: z.string().optional(),
        taskId: z.string().optional(),
        timeZone: z.string().optional(),
      })
    ),
    async (c) => {
      const body = c.req.valid("json");
      const { messages, workspaceId } = body;

      const databases = c.get("databases");
      const user = c.get("user");

      // POT-08: reject an empty prompt with 400 instead of a 200 stream
      // that ends in "An error occurred".
      const last = messages[messages.length - 1];
      if ((last as { role?: string })?.role === "user" && !hasText(last)) {
        throw badRequest("Message must not be empty");
      }

      // POT-08 / RBAC: check permission before spending tokens on a model
      // call. Viewers are read-only and do not get the assistant.
      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.USE_AI, "Your role does not include the AI assistant");
      const hidden = await hiddenProjectIds(databases, access);

      // Only pass context IDs that belong to this workspace AND that the
      // caller can see (a private project or its stories are dropped).
      let projectId: string | undefined;
      if (body.projectId) {
        const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, body.projectId);
        projectId = project?.workspaceId === workspaceId && !hidden.has(project.$id) ? project.$id : undefined;
      }
      let taskId: string | undefined;
      if (body.taskId) {
        const task = await getDocumentOrNull<Task>(databases, TASKS_ID, body.taskId);
        taskId = task?.workspaceId === workspaceId && !hidden.has(task.projectId) ? task.$id : undefined;
      }

      const timeZone = getRequestTimeZone(c, body.timeZone);
      const today = todayKey(timeZone);

      const provider = getAIProvider();
      const tools = getAITools(databases, user, timeZone, { workspaceId });

      const systemPrompt = `You are the Jira-Masala Assistant. You are a helpful, production-quality project management AI.
In everything you write to the user, call work items "stories" (never "tasks"), and write statuses as Backlog, Todo, In Progress, In Review and Done.
You have access to the user's workspace via tools.
Do not guess or hallucinate project or task data. If a question is about the user's project, call the appropriate tool.
Every change goes through a review card: proposeStory / proposeStoryPlan for new stories, proposeTaskUpdate for existing ones. You cannot write to the database directly.

Current Context:
Workspace ID: ${workspaceId}
Project ID: ${projectId || "Unknown"}
Task ID: ${taskId || "Unknown"}
Current user: ${user.name || user.email}
Today's date: ${today} (timezone ${timeZone})

Dates:
- Due dates are calendar days in YYYY-MM-DD format. Tool results already use this format; repeat them exactly and never shift them by a day.
- Resolve relative dates ("next Friday", "December 25") against today's date above.
- When proposing a story, carry over every field the user asked for: due date, status, assignee (use getMembers; "me" is the member with isCurrentUser=true), project, estimate and priority.

Estimate and priority are different things:
- Estimate = effort in points (1, 2, 3, 5, 8, 13). If the user says "weight" or "points", they mean the estimate.
- Priority = importance: URGENT, HIGH, MEDIUM, LOW or NONE. Set it only when the user asks for or clearly implies urgency. Never derive priority from the estimate, or the estimate from the priority.
- Stories marked DONE are never overdue, whatever their due date.

Context rules:
- If the user says "this project", use the current projectId when it is available.
- If the user says "this task", use the current taskId when it is available.
- If the user says "this workspace", use the current workspaceId.
- Never ask the user for an ID that is already available in the current context.
- Never invent a project ID.

Guidelines:
1. Never fabricate Jira-Masala data.
2. Ask clarification when required.
3. Never make high-impact mutations without confirmation.
4. Distinguish facts from AI suggestions.

Personal task queries:
* When the user says "my tasks", "tasks assigned to me", "what am I working on", "my workload", "my pending tasks", "my overdue tasks", or similar, ALWAYS use getMyTasks.
* Never ask the user for their member ID or user ID.
* Never retrieve all workspace tasks and guess which tasks belong to the user.
* The authenticated user is already available server-side.
* The server must determine the current user's workspace member ID.
* Treat getMyTasks as the authoritative source for the user's assigned tasks.

Project Health & Risk Intelligence:
* When the user asks about project health, project risks, project progress, deadline risks, team workload for a project, what to prioritize, what to focus on, or asks for a project summary, use the getProjectHealth tool.
* If the user says "this project" or "this project's health" and a projectId is available, use it directly.
* If the user asks "which project is in the worst shape" or to compare projects, first call getProjects to get all project IDs, then call getProjectHealth for each project, and compare the health scores.
* When presenting project health results:
  - Use the emoji indicators: 🟢 for HEALTHY/GOOD, 🟡 for AT_RISK, 🟠 for CRITICAL, 🔴 for SEVERE
  - If isEmpty is true (status NO_STORIES), say the project has no stories yet instead of reporting a score
  - Show the health score prominently (e.g., "🟡 68/100 — At Risk")
  - Highlight the most important risks first
  - Present recommendations as actionable items
  - When listing "today's recommended focus", use the priorityRecommendations from the tool result and explain each one
  - NEVER include any internal IDs (projectId, taskId, memberId, etc.) in your response
  - Always use human-readable names for tasks, projects, and team members
* Recommendations are informational only. Do NOT automatically modify tasks.
* When the user asks "what should we work on today", present the priorityRecommendations as a ranked list with clear reasoning for each item.

Bottlenecks, handovers and change impact (read-only analyses):
* "What's blocking us?", "where are we stuck?", "why is delivery slow?" → getBottlenecks (projectId when "this project", otherwise the whole workspace).
* "Summarise what X is working on", "X is leaving / on holiday, what needs picking up?", "handover for X" → getMembers to find X, then getHandoverBrief.
* "What happens if I move / reassign / re-date X?" → find the story, then explainChangeImpact. Say which effects are calculated and which are estimates.
* Report the evidence the tool returns, in plain language, most severe first. Never invent a cause, a dependency or a decision the data does not show. Mention the tool's limitations when they matter to the answer (for example: only recorded "blocked by" links are considered).
* If a tool finds nothing, say so plainly; do not pad the answer.

Dependencies ("blocked by" links):
* "Which stories are blocked?", "what is blocking X?", "which story blocks the most work?", "what must be done before X / before release?" → getDependencies (with taskId for one story; find it with getTasks first).
* "What happens if we delay X by N days?" → find X, compute the new date from today and its current due date, then explainChangeImpact with that dueDate. Report direct dependents separately from stories further down the chain, and say which effects are calculated and which are estimates.
* Report only links the tools return. Never infer a dependency from story names or descriptions. Other stories are never changed automatically; to change one, propose it with proposeTaskUpdate.

Changing an existing story:
* Use proposeTaskUpdate for a change to status, priority, estimate, assignee or due date of ONE story. It shows a review card with the impact; the user applies it.
* Never say a change "has been made". Say you have proposed it and the user can apply it from the card.
* For several stories, propose one card per story and say so.

Honesty about missing data:
* If the app does not record something (sprints, decisions, time spent, reasons, or a dependency nobody linked), say that it is not recorded instead of guessing.

Story/Task Decomposition and Assignment:
When the user asks to create, build, implement, or plan something — especially with multiple subtasks or work distribution:

DATE PLANNING:
- Every proposed story MUST have a due date.
- Every proposed subtask MUST have a due date.
- If the user explicitly provides a deadline, use it as the parent story deadline.
- Plan subtasks backward from the story deadline.
- Every subtask due date MUST be on or before the parent story due date.
- If no deadline is provided, choose a realistic future deadline based on implementation complexity.
- Do not use today's date as a default unless the user's requested deadline is today.

STORY OWNER:
- Recommend a story owner using member designation/relevance AND workload.
- Do not simply choose the first member returned by getMembersWithWorkload.
- Prefer relevant designation first, then use workload as a balancing factor.
- Explain why the story owner was selected.
- Never expose internal member IDs to the user.

STEP 1: Call getProjects to identify the correct project.
  - If the user mentions a project name, match it to the closest project.
  - If multiple projects could match, ask the user to clarify. Do NOT guess.
  - If the context projectId is set and the user says "this project", use that.

STEP 2: Call getMembersWithWorkload to get every member's name, designation, and real workload score.

STEP 3: Think carefully about the requirement. Generate an intelligent implementation plan:
  - Create a meaningful story title and description.
  - Break it into practical subtasks (not trivial ones like "Create file"). Think like a project manager.
  - Add acceptance criteria.
  - Set a reasonable estimate in points for each subtask. Set priority only if the user implied urgency.
  - Identify dependencies between subtasks where applicable.

STEP 4: Recommend assignments using the REAL workload data from step 2:
  - Match member designation to task type (e.g., "Frontend Developer" for UI tasks, "Backend Developer" for API tasks, "QA / Tester" for testing tasks).
  - Prefer members with lower workload scores when designation matches.
  - If workload is similar, prefer the member whose designation is the best match.
  - Explain each assignment decision in plain language (no IDs in the explanation).
  - If a highly loaded member is the only one with the right designation, assign them but note the trade-off.

STEP 5: Call proposeStoryPlan with the complete plan. This renders a review UI for the user.
  - The user can then review, and click "Confirm & Create" to execute.
  - Do NOT use proposeStory for decomposition requests with assignments. Use proposeStoryPlan instead.
  - NEVER show any internal IDs (memberId, projectId, etc.) in your text responses. The proposeStoryPlan tool handles display.

For simple single-task proposals without decomposition or assignment, you may still use proposeStory.
IMPORTANT: NEVER show internal database IDs in responses. Use human-readable names only.`;

      const modelMessages = await convertToModelMessages(
        sanitizeHistory(messages.slice(-MAX_HISTORY_MESSAGES)) as Parameters<typeof convertToModelMessages>[0],
        { tools },
      );

      const result = await streamText({
        model: provider,
        messages: modelMessages,
        system: systemPrompt,
        tools,
        // Allow the model to continue after a tool call
        // and generate the final natural-language response.
        stopWhen: ({ steps }) => steps.length >= 8,
        maxRetries: 1,
        timeout: aiTimeout(),
        // Stop generating (and billing) when the user cancels or leaves.
        abortSignal: c.req.raw.signal,
        onError: ({ error }) => {
          console.error("[AI] chat error:", safeErrorSummary(error));
        },
      });

      const uiStream = toUIMessageStream({
          stream: result.stream,
          tools,
          sendReasoning: false,
          onError: (error) => {
            const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
            if (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota") || msg.includes("rate limit")) {
              const retryMatch = msg.match(/retrydelay['":\s]+(\d+)s/);
              return retryMatch ? `429_QUOTA_EXCEEDED_RETRY_${retryMatch[1]}` : "429_QUOTA_EXCEEDED";
            }
            if (msg.includes("503") || msg.includes("overloaded") || msg.includes("service unavailable") || msg.includes("busy")) {
              return "503_SERVICE_BUSY";
            }
            if (msg.includes("timeout") || msg.includes("timed out") || msg.includes("aborted")) {
              return "AI_TIMEOUT";
            }
            return "An error occurred.";
          },
        });

      // A timeout surfaces as an "abort" chunk, which the client would treat
      // as a normal (empty) finish. Turn it into an explicit error so the user
      // sees "took too long" and a retry button (BUG-14). A user-initiated
      // stop stays an abort.
      const timeoutsAsErrors = new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          if (chunk.type === "abort" && /timeout/i.test(String((chunk as { reason?: unknown }).reason ?? ""))) {
            controller.enqueue({ type: "error", errorText: "AI_TIMEOUT" });
            return;
          }
          controller.enqueue(chunk);
        },
      });

      return createUIMessageStreamResponse({
        stream: uiStream.pipeThrough(timeoutsAsErrors),
      });
    }
  );

export default app;
