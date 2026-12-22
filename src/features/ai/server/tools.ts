import { tool } from "ai";
import { z } from "zod";
import { Query, type Databases } from "node-appwrite";
import {
  DATABASE_ID,
  PROJECTS_ID,
  TASKS_ID,
  MEMBERS_ID,
} from "@/config";
import { TaskStatus } from "@/features/tasks/types";
import { createAdminClient } from "@/lib/appwrite";
import { hiddenProjectIds, loadAccess, type AccessContext } from "@/lib/server/authz";
import { WorkspacePermission } from "@/lib/rbac";
import { dateKeyToStorage, diffDateKeys, toDateKey, todayKey } from "@/lib/dates";
import { TaskPriority, type Task } from "@/features/tasks/types";
import { isOverdue as isOverdueStory, isTerminal, priorityOf } from "@/lib/story-scales";
import { detectBottlenecks } from "@/features/insights/lib/bottlenecks";
import { explainChangeImpact } from "@/features/insights/lib/change-impact";
import { buildHandoverBrief } from "@/features/insights/lib/handover";
import { loadCommentsForTasks, loadInsightContext, toInsightTask } from "@/features/insights/server/service";
import { buildGraph, downstream, longestChains, upstream } from "@/features/dependencies/lib/graph";
import { getUserSummaries, listAllDocuments } from "@/lib/server/documents";

interface AIUser {
  $id: string;
  name?: string;
  email?: string;
}

interface AIProject {
  $id: string;
  name: string;
  imageUrl?: string;
}

interface AITask {
  $id: string;
  name: string;
  status: TaskStatus;
  dueDate?: string;
  projectId: string;
  assigneeId: string;
  description?: string;
  weight?: number;
  priority?: string;
}

interface AIMember {
  $id: string;
  userId: string;
  role: string;
  designation?: string;
}

// The workload formula lives in src/lib/workload.ts (pure, shared). Re-exported
// here so existing imports keep working.
export {
  computeWorkloadScore,
  DEFAULT_TASK_WEIGHT,
  DUE_SOON_DAYS,
  OVERLOADED_WORKLOAD_LEVEL,
  WORKLOAD_LEVEL_HIGH_THRESHOLD,
  WORKLOAD_LEVEL_MEDIUM_THRESHOLD,
  type WorkloadScore,
  type WorkloadTaskInput,
} from "@/lib/workload";
import { computeWorkloadScore } from "@/lib/workload";

/** Tool output for a task: dates as plain calendar days (BUG-15). */
const toAITaskResult = (task: AITask) => ({
  id: task.$id,
  name: task.name,
  status: task.status,
  dueDate: toDateKey(task.dueDate),
  projectId: task.projectId,
  assigneeId: task.assigneeId,
  description: task.description,
  /** Estimate in points (null = unestimated). */
  estimate: typeof task.weight === "number" ? task.weight : null,
  /** Priority (NONE when unset). Independent of the estimate. */
  priority: priorityOf(task),
});

export const getAITools = (
  databases: Databases,
  user: AIUser,
  timeZone: string = "UTC",
  /** The conversation's workspace: tools refuse any other workspace ID. */
  scope?: { workspaceId: string },
) => {
  const isOverdue = (task: AITask) => {
    if (task.status === TaskStatus.DONE) return false;
    const key = toDateKey(task.dueDate);
    return !!key && diffDateKeys(key, todayKey(timeZone)) < 0;
  };

  /**
   * Every tool call re-checks authorization with the shared RBAC model
   * (src/lib/rbac.ts) at execution time; nothing the model or the browser
   * sends is trusted:
   *  - the workspace must be the conversation's workspace (a model-supplied
   *    ID for another workspace is refused, even one the user belongs to);
   *  - the caller must still be a member with workspace.ai.use (checked
   *    fresh, so a removal or demotion applies to the next tool call);
   *  - private projects the caller cannot see are excluded from every result.
   */
  const checkWorkspaceAccess = async (workspaceId: string, permission: WorkspacePermission = WorkspacePermission.USE_AI) => {
    if (!user?.$id) throw new Error("Unauthorized");
    if (scope && workspaceId !== scope.workspaceId) {
      throw new Error("This conversation is about another workspace. Open that workspace to ask about it.");
    }
    let access: AccessContext;
    try {
      access = await loadAccess(databases, workspaceId, user.$id);
    } catch {
      throw new Error("You are not a member of this workspace");
    }
    if (!access.can(WorkspacePermission.USE_AI) || !access.can(permission)) {
      throw new Error("Your role does not allow this.");
    }
    const hidden = await hiddenProjectIds(databases, access);
    return { member: access.member, access, hidden };
  };

  /** A project the caller can see in this workspace (private projects look missing). */
  const projectInWorkspace = async (projectId: string, workspaceId: string, hidden?: Set<string>) => {
    const project = await databases.getDocument(DATABASE_ID, PROJECTS_ID, projectId).catch(() => null);
    return !!project && (project as unknown as { workspaceId: string }).workspaceId === workspaceId && !hidden?.has(projectId);
  };

  return {
    getMyTasks: tool({
      description: "Get tasks assigned to the currently authenticated user. Use this for \"my tasks\", \"tasks assigned to me\", \"what am I working on\", \"my workload\", \"my overdue tasks\", and similar personal task queries. Never ask the user for their member ID. When the user asks for overdue tasks, set overdue=true.",

      inputSchema: z.object({
        workspaceId: z.string(),
        projectId: z.string().optional(),
        status: z.nativeEnum(TaskStatus).optional(),
        search: z.string().optional(),
        overdue: z.boolean().optional(),
      }),

      execute: async ({
        overdue,
        workspaceId,
        projectId,
        status,
        search,
      }) => {
        try {
          const { member, hidden } = await checkWorkspaceAccess(workspaceId);
          if (projectId && hidden.has(projectId)) return { error: "Project not found in this workspace." };

          const queries = [
            Query.equal("workspaceId", workspaceId),
            Query.equal("assigneeId", member.$id),
          ];

          if (projectId) {
            queries.push(Query.equal("projectId", projectId));
          }

          if (status) {
            queries.push(Query.equal("status", status));
          }

          if (search) {
            queries.push(Query.search("name", search));
          }

          const tasks = await listAllDocuments(databases, TASKS_ID, queries);

          let resultTasks = (tasks as unknown as AITask[]).filter((t) => !hidden.has(t.projectId));
          if (overdue) {
            resultTasks = resultTasks.filter(isOverdue);
          }

          return resultTasks.map(toAITaskResult);
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get stories",
          };
        }
      },
    }),


    getProjects: tool({
      description: "Get projects in the current workspace. Use this when the user asks about available projects or needs project information.",

      inputSchema: z.object({
        workspaceId: z.string(),
      }),

      execute: async ({ workspaceId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId);

          const projects = await databases.listDocuments(
            DATABASE_ID,
            PROJECTS_ID,
            [Query.equal("workspaceId", workspaceId)]
          );

          return (projects.documents as unknown as AIProject[]).filter((project) => !hidden.has(project.$id)).map((project) => ({
            id: project.$id,
            name: project.name,
            imageUrl: project.imageUrl,
          }));
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get projects",
          };
        }
      },
    }),

    getTasks: tool({
      description: "Get tasks from the workspace. Use this for general task queries, project-specific task queries, status filtering, assignee filtering, and task-name searches. If the user asks about their own tasks, use getMyTasks instead.",

      inputSchema: z.object({
        workspaceId: z.string(),
        projectId: z.string().optional(),
        status: z.nativeEnum(TaskStatus).optional(),
        search: z.string().optional(),
        assigneeId: z.string().optional(),
        overdue: z.boolean().optional(),
      }),

      execute: async ({
        overdue,
        workspaceId,
        projectId,
        status,
        search,
        assigneeId,
      }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId);
          if (projectId && hidden.has(projectId)) return { error: "Project not found in this workspace." };

          const queries = [
            Query.equal("workspaceId", workspaceId),
          ];

          if (projectId) {
            queries.push(Query.equal("projectId", projectId));
          }

          if (status) {
            queries.push(Query.equal("status", status));
          }

          if (assigneeId) {
            queries.push(Query.equal("assigneeId", assigneeId));
          }

          if (search) {
            queries.push(Query.search("name", search));
          }

          const tasks = await listAllDocuments(databases, TASKS_ID, queries);

          let resultTasks = (tasks as unknown as AITask[]).filter((t) => !hidden.has(t.projectId));
          if (overdue) {
            resultTasks = resultTasks.filter(isOverdue);
          }

          return resultTasks.map(toAITaskResult);
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get stories",
          };
        }
      },
    }),

    getMembers: tool({
      description:
        "Get the members of a workspace. Use this when the user wants to assign a task to someone.",

      inputSchema: z.object({
        workspaceId: z.string(),
      }),

      execute: async ({ workspaceId }) => {
        try {
          await checkWorkspaceAccess(workspaceId);

          const members = (await listAllDocuments(databases, MEMBERS_ID, [
            Query.equal("workspaceId", workspaceId),
          ])) as unknown as AIMember[];
          const { users } = await createAdminClient();
          const names = await getUserSummaries(users, members.map((m) => m.userId));

          // BUG-06: names let the model resolve "assign to Alish", and
          // isCurrentUser resolves "assigned to me".
          return members.map((member) => ({
            id: member.$id,
            name: names.get(member.userId)?.name ?? "Unknown user",
            role: member.role,
            designation: member.designation,
            isCurrentUser: member.userId === user.$id,
          }));
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get members",
          };
        }
      },
    }),

    // ──────────────────────────────────────────────────────
    // NEW TOOL: Get members with computed workload data
    // ──────────────────────────────────────────────────────
    getMembersWithWorkload: tool({
      description:
        "Get workspace members together with their current workload analysis. Returns each member's name, designation/role, active task count, total open estimate points (activeWeight), overdue count, and a computed workload score. Use this BEFORE calling proposeStoryPlan so you can recommend fair task assignments. Also use this when the user asks about team workload or capacity.",

      inputSchema: z.object({
        workspaceId: z.string(),
      }),

      execute: async ({ workspaceId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId);

          const { users } = await createAdminClient();

          // Fetch all workspace members
          const membersResult = await databases.listDocuments(
            DATABASE_ID,
            MEMBERS_ID,
            [Query.equal("workspaceId", workspaceId)]
          );
          const members = membersResult.documents as unknown as AIMember[];

          // Fetch all workspace tasks (non-DONE for workload)
          // Workload counts only stories the caller can see.
          const allTasks = ((await listAllDocuments(databases, TASKS_ID, [
            Query.equal("workspaceId", workspaceId),
          ])) as unknown as AITask[]).filter((t) => !hidden.has(t.projectId));

          // Build per-member workload data
          const memberWorkloads = await Promise.all(
            members.map(async (member) => {
              // Get user display name
              let displayName = "Unknown";
              try {
                const userInfo = await users.get(member.userId);
                displayName = userInfo.name || userInfo.email;
              } catch {
                displayName = member.userId;
              }

              // Filter tasks assigned to this member
              const memberTasks = allTasks.filter(
                (t) => t.assigneeId === member.$id
              );

              const workload = computeWorkloadScore(memberTasks, new Date(), timeZone);

              return {
                memberId: member.$id,
                name: displayName,
                isCurrentUser: member.userId === user.$id,
                role: member.role,
                designation: member.designation || "Unassigned",
                activeTasks: workload.activeTasks,
                activeWeight: workload.activeWeight,
                overdueTasks: workload.overdueTasks,
                upcomingDeadlineTasks: workload.upcomingDeadlineTasks,
                workloadScore: workload.workloadScore,
                workloadLevel: workload.workloadLevel,
              };
            })
          );

          return memberWorkloads;
        } catch (error: unknown) {
          return {
            error:
              error instanceof Error
                ? error.message
                : "Unable to get members with workload",
          };
        }
      },
    }),

    // ──────────────────────────────────────────────────────
    // PROJECT HEALTH & RISK INTELLIGENCE (Task 2)
    // ──────────────────────────────────────────────────────
    getProjectHealth: tool({
      description: `Analyze a project's health, risks, workload, and produce actionable recommendations.
Use this tool when the user asks about:
- project health, project status, project overview, project summary
- whether a project is at risk, why a project is behind
- project risks, what could go wrong, what could delay the project
- deadline risks, which deadlines are at risk
- what the team should prioritize, what to work on today, what to focus on
- project progress, how far along we are, completion status
- whether anyone is overloaded, workload across the team for a project
- comparing project health across projects (call for each project)

The tool returns a full deterministic analysis: health score, metrics, risks, workload, and priority recommendations.
You should then explain the results in natural language, highlighting the most important findings.
Do NOT repeat internal IDs in your response. Use task names and member names only.`,

      inputSchema: z.object({
        workspaceId: z.string().describe("The workspace ID"),
        projectId: z.string().describe("The project ID to analyze"),
      }),

      execute: async ({ workspaceId, projectId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId);

          // The project must be in this workspace and visible to the caller.
          if (!(await projectInWorkspace(projectId, workspaceId, hidden))) {
            return { error: "Project not found in this workspace." };
          }

          const { analyzeProjectHealth } = await import("./project-health");
          const result = await analyzeProjectHealth(databases, workspaceId, projectId, { timeZone });
          return result;
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to analyze project health",
          };
        }
      },
    }),

    // ──────────────────────────────────────────────────────
    // EXISTING: Simple story proposal (kept for backward compat)
    // ──────────────────────────────────────────────────────

    proposeStory: tool({
  description:
    "Propose a new software story for the Create Story form. This does not create anything in the database. The user must review and confirm it. Always carry over every field the user asked for: due date, status, assignee, project, estimate (points) and priority. The words weight or points from the user mean the estimate.",

  inputSchema: z.object({
    title: z.string(),

    description: z.string(),

    projectId: z.string().describe("Project ID from getProjects."),

    projectName: z.string().optional().describe("Human-readable project name."),

    dueDate: z
      .string()
      .optional()
      .describe(
        "Due date as a calendar day in YYYY-MM-DD format (no time). Use exactly the date the user asked for. If none was given, choose a realistic future date."
      ),

    status: z
      .nativeEnum(TaskStatus)
      .optional()
      .describe("Initial status. Use the status the user asked for (e.g. 'Todo' → TODO); default BACKLOG."),

    assigneeId: z
      .string()
      .optional()
      .describe(
        "Member ID (the `id` field from getMembers) of the assignee. For 'assign to me' use the member with isCurrentUser=true."
      ),

    assigneeName: z
      .string()
      .optional()
      .describe(
        "Human-readable name of the recommended assignee."
      ),

    estimate: z
      .number()
      .int()
      .min(1)
      .max(13)
      .optional()
      .describe("Estimate in points (effort, not importance): 1, 2, 3, 5, 8 or 13."),

    priority: z
      .enum(TaskPriority)
      .optional()
      .describe("Priority (importance, not size). Only set it when the user asked for or clearly implied an urgency; otherwise omit it."),

    acceptanceCriteria: z.array(z.string()),

    subtasks: z.array(
      z.object({
        title: z.string(),
        description: z.string().optional(),
        estimate: z
          .number()
          .int()
          .min(1)
          .max(13)
          .optional()
          .describe("Estimate in points."),
      })
    ),
  }),
}),

    // ──────────────────────────────────────────────────────
    // NEW TOOL: Full story plan with assignment recommendations
    // ──────────────────────────────────────────────────────
    proposeStoryPlan: tool({
      description: `Propose a comprehensive story/task decomposition plan with intelligent assignment recommendations.
Use this when the user asks to:
- Break down a requirement into tasks and assign them
- Create a story with fair work distribution
- Plan implementation work across team members
- Build something and distribute work to the team

IMPORTANT: Before calling this tool, you MUST first call getMembersWithWorkload to get real workload data.
Then use that data to select appropriate assignees.

WORKFLOW:
1. Call getProjects to identify the correct project
2. Call getMembersWithWorkload to get team workload
3. Analyze the requirement and generate subtasks
4. Use workload data + member designations to recommend assignees
5. Call this tool with the complete plan

This tool renders a reviewable UI card. Nothing is created in the database until the user clicks "Confirm & Create".

Rules for assignment:
- Consider member designation (e.g., "Frontend Developer" for UI tasks, "Backend Developer" for API tasks)
- Consider current workload score (prefer members with lower workload)
- Consider role relevance over pure workload balance
- Explain WHY each member was selected
- Never expose internal IDs in assignmentReason or explanation text`,

      inputSchema: z.object({
        story: z.object({
          title: z.string().describe("Story/epic title"),
          description: z.string().describe("Detailed description of the story"),
          projectId: z.string().describe("Project ID from getProjects"),
          projectName: z.string().describe("Human-readable project name"),

          estimate: z
            .number()
            .int()
            .min(1)
            .max(13)
            .optional()
            .describe("Story estimate in points: 1, 2, 3, 5, 8 or 13"),

          priority: z
            .enum(TaskPriority)
            .optional()
            .describe("Story priority, only when the user asked for or implied an urgency"),

          dueDate: z
            .string()
            .describe(
              "Story deadline as a calendar day in YYYY-MM-DD format. If the user gives a deadline, use it exactly. If no deadline is given, choose a reasonable future deadline based on the estimated implementation effort."
            ),

          suggestedAssigneeId: z
            .string()
            .optional()
            .describe(
              "Member ID of the recommended story owner from getMembersWithWorkload."
            ),

          suggestedAssigneeName: z
            .string()
            .optional()
            .describe("Human-readable name of the recommended story owner."),

          assignmentReason: z
            .string()
            .optional()
            .describe(
              "Human-readable explanation for why this member should own the story. Never include internal IDs."
            ),

          acceptanceCriteria: z
            .array(z.string())
            .describe("List of acceptance criteria"),
        }),

  subtasks: z.array(
  z.object({
    title: z.string().describe("Subtask title"),

    description: z
      .string()
      .optional()
      .describe("Brief description of the subtask"),

    estimate: z
      .number()
      .int()
      .min(1)
      .max(13)
      .optional()
      .describe("Subtask estimate in points: 1, 2, 3, 5, 8 or 13"),

    dueDate: z
      .string()
      .describe(
        "Subtask deadline as a calendar day in YYYY-MM-DD format. It must be on or before the parent story deadline."
      ),

    suggestedAssigneeId: z
      .string()
      .optional()
      .describe("Member ID from getMembersWithWorkload"),

    suggestedAssigneeName: z
      .string()
      .optional()
      .describe("Display name of the suggested assignee"),

    assignmentReason: z
      .string()
      .optional()
      .describe(
        "Human-readable reason for this assignment (no IDs)"
      ),

    dependsOn: z
      .string()
      .optional()
      .describe(
        "Title of another subtask this depends on, if applicable"
      ),
  })
),

        workloadSummary: z.array(
          z.object({
            memberName: z.string(),
            memberId: z.string(),
            designation: z.string(),
            currentWorkload: z
              .string()
              .describe("Current workload level: Low, Medium, or High"),
            currentScore: z.number().describe("Current workload score"),
            proposedNewTasks: z
              .number()
              .describe("Number of new tasks proposed for this member"),
          })
        ),

        explanation: z
          .string()
          .describe(
            "Overall explanation of the plan and assignment rationale. Do not include any internal IDs."
          ),
      }),

      // No execute — this is a UI-only tool. The frontend renders the proposal card.
    }),

    proposeTaskUpdate: tool({
      description:
        "Propose a change to ONE existing story (status, priority, estimate, assignee or due date). This renders a review card with the current values, the proposed values and the impact on workload and deadlines. Nothing changes until the user clicks Apply. Use getTasks or getMyTasks first to find the story id, and getMembers for an assignee id. Never claim the change was made: the user applies it.",

      inputSchema: z.object({
        taskId: z.string().describe("Story id from getTasks/getMyTasks."),
        status: z.enum(TaskStatus).optional(),
        priority: z.enum(TaskPriority).optional().describe("New priority (importance)."),
        estimate: z.number().int().min(1).max(13).optional().describe("New estimate in points (effort)."),
        assigneeId: z.string().optional().describe("Member id from getMembers."),
        dueDate: z.string().optional().describe("New due date, YYYY-MM-DD."),
        reason: z.string().max(300).optional().describe("One sentence on why, in plain language, with no ids."),
      }),
    }),

    // ──────────────────────────────────────────────────────
    // INSIGHTS (read-only, evidence-based)
    // ──────────────────────────────────────────────────────
    getBottlenecks: tool({
      description: `Find where work is piling up in a project or the whole workspace: review queues, stories stalled in progress, overdue work concentrated on one person, open work concentrated on one person, stories due but not started, and stories assigned to people who left.
Use it for "what's blocking us", "where are we stuck", "why is delivery slow", "what's the bottleneck".
Each finding has evidence, the stories involved and a suggested action. Present the evidence, do not invent causes, and mention the limitations (dependencies are not tracked).`,
      inputSchema: z.object({
        workspaceId: z.string(),
        projectId: z.string().optional().describe("Limit to one project; omit for the whole workspace."),
      }),
      execute: async ({ workspaceId, projectId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId, WorkspacePermission.VIEW_INSIGHTS);
          if (projectId && !(await projectInWorkspace(projectId, workspaceId, hidden))) {
            return { error: "Project not found in this workspace." };
          }
          const context = await loadInsightContext(databases, workspaceId, { projectId, hiddenProjectIds: hidden });
          return detectBottlenecks({ ...context, timeZone });
        } catch (error: unknown) {
          return { error: error instanceof Error ? error.message : "Unable to analyse bottlenecks" };
        }
      },
    }),

    getHandoverBrief: tool({
      description: `Prepare a handover brief for one member: their open stories by urgency, what needs attention (overdue, due soon, stalled, waiting for review, open question), unanswered questions on their stories, recent discussion, recently finished work and colleagues with the lightest workload.
Use it for "summarise what X is working on", "X is going on leave, what should someone pick up", "handover for X". Use getMembers to find the member id ("me" is isCurrentUser=true).
Only report what the brief contains. Decisions are not recorded in the app, so never present a comment as a decision.`,
      inputSchema: z.object({
        workspaceId: z.string(),
        memberId: z.string().describe("Member id from getMembers."),
        projectId: z.string().optional(),
      }),
      execute: async ({ workspaceId, memberId, projectId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId, WorkspacePermission.GENERATE_HANDOVER);
          const target = await databases.getDocument(DATABASE_ID, MEMBERS_ID, memberId).catch(() => null);
          if (!target || (target as unknown as AIMember & { workspaceId: string }).workspaceId !== workspaceId) {
            return { error: "That member is not in this workspace." };
          }
          if (projectId && !(await projectInWorkspace(projectId, workspaceId, hidden))) {
            return { error: "Project not found in this workspace." };
          }
          const context = await loadInsightContext(databases, workspaceId, { projectId, hiddenProjectIds: hidden });
          const comments = await loadCommentsForTasks(
            databases,
            workspaceId,
            context.tasks.filter((t) => t.assigneeId === memberId).map((t) => t.id),
          );
          return buildHandoverBrief({ ...context, memberId, comments, timeZone });
        } catch (error: unknown) {
          return { error: error instanceof Error ? error.message : "Unable to prepare the handover brief" };
        }
      },
    }),

    getDependencies: tool({
      description: `Read recorded story dependencies ("blocked by" links). Read-only.
- With taskId: what that story waits on (direct and further up the chain) and what waits on it (direct and further down).
- Without taskId: blocked stories, the stories blocking the most work, overdue blockers and the longest chain, for the workspace or one project.
Use it for "which stories are blocked", "what is blocking X", "which story blocks the most work", "what must be done before X / before release". Find a story's id with getTasks first.
Only report links this tool returns; never infer a dependency from names or descriptions.`,
      inputSchema: z.object({
        workspaceId: z.string(),
        projectId: z.string().optional(),
        taskId: z.string().optional().describe("Story id from getTasks/getMyTasks."),
      }),
      execute: async ({ workspaceId, projectId, taskId }) => {
        try {
          const { hidden } = await checkWorkspaceAccess(workspaceId, WorkspacePermission.VIEW_INSIGHTS);
          if (projectId && !(await projectInWorkspace(projectId, workspaceId, hidden))) {
            return { error: "Project not found in this workspace." };
          }
          const context = await loadInsightContext(databases, workspaceId, { projectId, withHistory: false, hiddenProjectIds: hidden });
          const all = [...context.contextTasks, ...context.tasks];
          const byId = new Map(all.map((t) => [t.id, t]));
          const graph = buildGraph(context.dependencies);
          const today = todayKey(timeZone);
          const describe = (id: string) => {
            const t = byId.get(id);
            if (!t) return null;
            return {
              id,
              name: t.name,
              status: t.status,
              done: isTerminal(t.status),
              owner: context.memberNames.get(t.assigneeId) ?? "Former member",
              dueDate: toDateKey(t.dueDate ?? undefined),
              overdue: isOverdueStory(t, today),
            };
          };
          const list = (ids: Iterable<string>) => Array.from(ids).map(describe).filter((x): x is NonNullable<typeof x> => !!x);

          if (taskId) {
            const story = describe(taskId);
            if (!story) return { error: "Story not found in this scope." };
            const up = upstream(graph, taskId);
            const down = downstream(graph, taskId);
            return {
              story,
              waitsOnDirectly: list(graph.blockedBy.get(taskId) ?? []),
              mustFinishFirst: list(Array.from(up.keys()).sort((a, b) => up.get(b)! - up.get(a)!)).filter((s) => !s.done),
              blocksDirectly: list(graph.blocks.get(taskId) ?? []),
              affectedDownstream: list(Array.from(down.keys()).sort((a, b) => down.get(a)! - down.get(b)!)).filter((s) => !s.done),
              isBlocked: list(graph.blockedBy.get(taskId) ?? []).some((s) => !s.done),
            };
          }

          const open = context.tasks.filter((t) => !isTerminal(t.status));
          const openIds = new Set(all.filter((t) => !isTerminal(t.status)).map((t) => t.id));
          const blocked = open
            .map((t) => ({ story: describe(t.id)!, waitingOn: list(graph.blockedBy.get(t.id) ?? []).filter((b) => !b.done) }))
            .filter((x) => x.waitingOn.length > 0);
          const blockers = open
            .map((t) => ({
              story: describe(t.id)!,
              blocksDirectly: Array.from(graph.blocks.get(t.id) ?? []).filter((id) => openIds.has(id)).length,
              blocksInTotal: Array.from(downstream(graph, t.id).keys()).filter((id) => openIds.has(id)).length,
            }))
            .filter((x) => x.blocksDirectly > 0)
            .sort((a, b) => b.blocksInTotal - a.blocksInTotal);
          const chain = longestChains(context.dependencies, (id) => openIds.has(id)).longest;
          return {
            recordedLinks: context.dependencies.length,
            blockedStories: blocked,
            topBlockers: blockers.slice(0, 5),
            overdueBlockers: blockers.filter((b) => b.story.overdue),
            longestOpenChain: chain.length >= 2 ? list(chain) : [],
          };
        } catch (error: unknown) {
          return { error: error instanceof Error ? error.message : "Unable to read dependencies" };
        }
      },
    }),

    explainChangeImpact: tool({
      description: `Work out what a change to a story would do BEFORE anyone makes it: workload before/after for the people involved (reassignment), and deadline effects (due date or status). Read-only.
Use it for "what happens if I move X to Ben", "can we pull the deadline of X to Friday", "what if X is done". Say which effects are calculated and which are estimates, and that dependencies are not tracked. If the user then wants the change, call proposeTaskUpdate.`,
      inputSchema: z.object({
        taskId: z.string(),
        assigneeId: z.string().optional(),
        dueDate: z.string().optional().describe("YYYY-MM-DD"),
        estimate: z.number().int().min(1).max(13).optional().describe("New estimate in points."),
        status: z.enum(TaskStatus).optional(),
      }),
      execute: async ({ taskId, estimate, ...rest }) => {
        const change = { ...rest, ...(estimate !== undefined ? { weight: estimate } : {}) };
        try {
          const task = (await databases.getDocument(DATABASE_ID, TASKS_ID, taskId).catch(() => null)) as unknown as (AITask & { workspaceId: string; $createdAt: string; $updatedAt: string }) | null;
          if (!task) return { error: "Story not found." };
          const { hidden } = await checkWorkspaceAccess(task.workspaceId);
          if (hidden.has(task.projectId)) return { error: "Story not found." };
          const context = await loadInsightContext(databases, task.workspaceId, { withHistory: false, hiddenProjectIds: hidden });
          if (change.assigneeId && !context.memberNames.has(change.assigneeId)) {
            return { error: "That assignee is not a member of this workspace." };
          }
          const due = change.dueDate ? toDateKey(change.dueDate) : undefined;
          if (change.dueDate && !due) return { error: "The due date is not a valid YYYY-MM-DD date." };
          const impact = explainChangeImpact({
            task: toInsightTask(task as unknown as Task),
            change: { ...change, ...(due ? { dueDate: dateKeyToStorage(due) } : {}) },
            workspaceTasks: context.tasks,
            memberNames: context.memberNames,
            dependencies: context.dependencies,
            timeZone,
          });
          return impact;
        } catch (error: unknown) {
          return { error: error instanceof Error ? error.message : "Unable to work out the impact" };
        }
      },
    }),
  };
};