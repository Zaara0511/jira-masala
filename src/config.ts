export const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID!;
export const WORKSPACES_ID = process.env.NEXT_PUBLIC_APPWRITE_WORKSPACES_ID!;
export const MEMBERS_ID = process.env.NEXT_PUBLIC_APPWRITE_MEMBERS_ID!;
export const PROJECTS_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECTS_ID!;
export const TASKS_ID = process.env.NEXT_PUBLIC_APPWRITE_TASKS_ID!;
export const ACTIVITIES_ID = process.env.NEXT_PUBLIC_APPWRITE_ACTIVITIES_ID!;
export const IMAGES_BUCKET_ID = process.env.NEXT_PUBLIC_APPWRITE_IMAGES_BUCKET_ID!;
export const NOTIFICATIONS_ID = process.env.NEXT_PUBLIC_APPWRITE_NOTIFICATIONS_ID!;
export const COMMENTS_ID = process.env.NEXT_PUBLIC_APPWRITE_COMMENTS_ID!;
export const DEPENDENCIES_ID = process.env.NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID!;
export const PROJECT_MEMBERS_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID!;

/**
 * Optional features. Each is switched on by its collection ID setting; when
 * the setting is missing the feature is hidden completely and its fields are
 * never sent (the database may not have them). See the go-live runbook.
 */
export const SPRINTS_ID = process.env.NEXT_PUBLIC_APPWRITE_SPRINTS_ID || "";
export const SPRINTS_ENABLED = SPRINTS_ID !== "";
export const EPICS_ID = process.env.NEXT_PUBLIC_APPWRITE_EPICS_ID || "";
export const EPICS_ENABLED = EPICS_ID !== "";
