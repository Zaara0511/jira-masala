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
import { getMember } from "@/features/members/utils";
import { createAdminClient } from "@/lib/appwrite";
import { diffDateKeys, toDateKey, todayKey } from "@/lib/dates";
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
}

interface AIMember {
  $id: string;
  userId: string;
  role: string;
  designation?: string;
}

/**
 * ─── CANONICAL TASK 1 WORKLOAD ENGINE ─────────────────────────────
 *
 * This is the SINGLE source of truth for workload scoring in the app.
 * It is used by:
 *   - the `getMembersWithWorkload` AI tool (Task 1 fair assignment), and
 *   - the Project Health engine (`../project-health.ts`) (Task 2).
 *
 * Do NOT duplicate this formula anywhere else.
 */

/** Default weight applied to unweighted tasks (Task 1 convention: MEDIUM). */
export const DEFAULT_TASK_WEIGHT = 3;

/** Deadline window used by Task 1 (and Project Health): tasks due within 3 days. */
export const DUE_SOON_DAYS = 3;

/** Task 1 workload level that counts as an "overloaded" member. */
export const OVERLOADED_WORKLOAD_LEVEL = "High";

/** Task 1 workload level boundaries (score thresholds). */
export const WORKLOAD_LEVEL_MEDIUM_THRESHOLD = 15;
export const WORKLOAD_LEVEL_HIGH_THRESHOLD = 35;

export interface WorkloadTaskInput {
  status: TaskStatus;
  dueDate?: string;
  weight?: number;
};

export interface WorkloadScore {
  activeTasks: number;
  activeWeight: number;
  overdueTasks: number;
  upcomingDeadlineTasks: number;
  workloadScore: number;
  workloadLevel: "Low" | "Medium" | "High";
};

/**
 * Compute a deterministic workload score for a member based on their active tasks.
 *
 * Formula:
 *   baseWeight       = sum of (task.weight ?? 3) for all active tasks
 *   overduePenalty    = overdueCount * 4
 *   deadlinePressure  = count of tasks due within 3 days * 2
 *   taskCountFactor   = activeCount * 0.5  (mild penalty for juggling many tasks)
 *
 *   workloadScore = baseWeight + overduePenalty + deadlinePressure + taskCountFactor
 *
 * Thresholds (workload levels), applied to the exact (unrounded) score:
 *   Low    : score <  15
 *   Medium : score >= 15 and < 35
 *   High   : score >= 35   (an "overloaded" member for Project Health)
 *
 * The returned workloadScore is rounded to one decimal place for display.
 * The formula is documented in docs/WORKLOAD_SCORING.md (POT-01).
 *
 * Deadline model (single deadline concept for the whole app):
 *   overdue            = due date before "today"
 *   upcomingDeadline   = due within the next 3 days (today .. today + 3d)
 * Days are calendar days in the user's timezone (POT-02); a story due today
 * is upcoming, not overdue.
 *
 * @param tasks    Tasks belonging to a single member (any status; DONE is ignored).
 * @param now      Centralised reference time so one analysis is internally consistent.
 * @param timeZone The user's IANA timezone, used to decide what "today" is.
 */
export function computeWorkloadScore(
  tasks: WorkloadTaskInput[],
  now: Date = new Date(),
  timeZone: string = "UTC",
): WorkloadScore {
  const today = todayKey(timeZone, now);

  const activeTasks = tasks.filter(
    (t) => t.status !== TaskStatus.DONE
  );

  let activeWeight = 0;
  let overdueTasks = 0;
  let upcomingDeadlineTasks = 0;

  for (const task of activeTasks) {
    const weight = task.weight ?? DEFAULT_TASK_WEIGHT; // default weight for unweighted tasks
    activeWeight += weight;

    const dueKey = toDateKey(task.dueDate);
    if (dueKey) {
      const days = diffDateKeys(dueKey, today);
      if (days < 0) {
        overdueTasks++;
      } else if (days <= DUE_SOON_DAYS) {
        upcomingDeadlineTasks++;
      }
    }
  }

  const overduePenalty = overdueTasks * 4;
  const deadlinePressure = upcomingDeadlineTasks * 2;
  const taskCountFactor = activeTasks.length * 0.5;

  // BUG-11: classify on the exact score. Rounding first turned 34.5 into 35
  // and flagged a member as overloaded who is below the threshold.
  const rawScore = activeWeight + overduePenalty + deadlinePressure + taskCountFactor;
  const workloadScore = Math.round(rawScore * 10) / 10;

  let workloadLevel: "Low" | "Medium" | "High";
  if (rawScore < WORKLOAD_LEVEL_MEDIUM_THRESHOLD) {
    workloadLevel = "Low";
  } else if (rawScore < WORKLOAD_LEVEL_HIGH_THRESHOLD) {
    workloadLevel = "Medium";
  } else {
    workloadLevel = "High";
  }

  return {
    activeTasks: activeTasks.length,
    activeWeight,
    overdueTasks,
    upcomingDeadlineTasks,
    workloadScore,
    workloadLevel,
  };
}

/** Tool output for a task: dates as plain calendar days (BUG-15). */
const toAITaskResult = (task: AITask) => ({
  id: task.$id,
  name: task.name,
  status: task.status,
  dueDate: toDateKey(task.dueDate),
  projectId: task.projectId,
  assigneeId: task.assigneeId,
  description: task.description,
  weight: task.weight,
});

export const getAITools = (
  databases: Databases,
  user: AIUser,
  timeZone: string = "UTC",
) => {
  const isOverdue = (task: AITask) => {
    if (task.status === TaskStatus.DONE) return false;
    const key = toDateKey(task.dueDate);
    return !!key && diffDateKeys(key, todayKey(timeZone)) < 0;
  };

  const checkWorkspaceAccess = async (workspaceId: string) => {
    if (!user?.$id) {
      throw new Error("Unauthorized");
    }

    const member = await getMember({
      databases,
      workspaceId,
      userId: user.$id,
    });

    if (!member) {
      throw new Error("You are not a member of this workspace");
    }

    return member;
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
          const member = await checkWorkspaceAccess(workspaceId);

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

          let resultTasks = tasks as unknown as AITask[];
          if (overdue) {
            resultTasks = resultTasks.filter(isOverdue);
          }

          return resultTasks.map(toAITaskResult);
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get tasks",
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
          await checkWorkspaceAccess(workspaceId);

          const projects = await databases.listDocuments(
            DATABASE_ID,
            PROJECTS_ID,
            [Query.equal("workspaceId", workspaceId)]
          );

          return (projects.documents as unknown as AIProject[]).map((project) => ({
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
          await checkWorkspaceAccess(workspaceId);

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

          let resultTasks = tasks as unknown as AITask[];
          if (overdue) {
            resultTasks = resultTasks.filter(isOverdue);
          }

          return resultTasks.map(toAITaskResult);
        } catch (error: unknown) {
          return {
            error: error instanceof Error ? error.message : "Unable to get tasks",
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
        "Get workspace members together with their current workload analysis. Returns each member's name, designation/role, active task count, active task weight, overdue count, and a computed workload score. Use this BEFORE calling proposeStoryPlan so you can recommend fair task assignments. Also use this when the user asks about team workload or capacity.",

      inputSchema: z.object({
        workspaceId: z.string(),
      }),

      execute: async ({ workspaceId }) => {
        try {
          await checkWorkspaceAccess(workspaceId);

          const { users } = await createAdminClient();

          // Fetch all workspace members
          const membersResult = await databases.listDocuments(
            DATABASE_ID,
            MEMBERS_ID,
            [Query.equal("workspaceId", workspaceId)]
          );
          const members = membersResult.documents as unknown as AIMember[];

          // Fetch all workspace tasks (non-DONE for workload)
          const allTasks = (await listAllDocuments(databases, TASKS_ID, [
            Query.equal("workspaceId", workspaceId),
          ])) as unknown as AITask[];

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
          await checkWorkspaceAccess(workspaceId);

          // Verify the project belongs to this workspace
          const project = await databases.getDocument(
            DATABASE_ID,
            PROJECTS_ID,
            projectId,
          );
          if ((project as unknown as { workspaceId: string }).workspaceId !== workspaceId) {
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
    "Propose a new software story for the Create Story form. This does not create anything in the database. The user must review and confirm it. Always carry over every field the user asked for: due date, status, assignee, project and weight.",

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

    priority: z
      .number()
      .int()
      .min(1)
      .max(13)
      .optional()
      .describe("Task weight from 1 to 13."),

    acceptanceCriteria: z.array(z.string()),

    subtasks: z.array(
      z.object({
        title: z.string(),
        description: z.string().optional(),
        priority: z
          .number()
          .int()
          .min(1)
          .max(13)
          .optional(),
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

          priority: z
            .number()
            .int()
            .min(1)
            .max(13)
            .optional()
            .describe("Story weight from 1 to 13"),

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

    priority: z
      .number()
      .int()
      .min(1)
      .max(13)
      .optional()
      .describe("Subtask weight from 1 to 13"),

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
        "Propose an update to an existing task. This does not modify the database until the user confirms.",

      inputSchema: z.object({
        taskId: z.string(),
        status: z.nativeEnum(TaskStatus).optional(),
        weight: z
          .number()
          .int()
          .min(1)
          .max(13)
          .optional(),
        assigneeId: z.string().optional(),
      }),
    }),
  };
};