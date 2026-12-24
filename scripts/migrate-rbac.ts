/**
 * RBAC migration CLI. Dry run by default; see scripts/rbac-migration.ts for
 * exactly what it changes and docs/RBAC_ARCHITECTURE.md §Migration.
 *
 *   RBAC_MIGRATION_TARGET=staging npx tsx scripts/migrate-rbac.ts
 *   RBAC_MIGRATION_TARGET=staging npx tsx scripts/migrate-rbac.ts --apply
 *   RBAC_MIGRATION_TARGET=production npx tsx scripts/migrate-rbac.ts --apply --confirm-production=<projectId>
 *
 * Options:
 *   --apply                   write the planned changes (otherwise: preview only)
 *   --promote-oldest-admin    for workspaces with no owner, make the oldest admin
 *                             the owner (adds powers; never done without this flag)
 *   --json                    print the plan as JSON
 *
 * Safety:
 *   - RBAC_MIGRATION_TARGET must be local, staging or production, and is printed
 *     with the endpoint and project ID before anything else.
 *   - Writing to production also needs --confirm-production=<the project ID>.
 */
import { Client, Databases } from "node-appwrite";

import { applyRbacMigration, planRbacMigration, type MigrationIds } from "./rbac-migration";

const TARGETS = ["local", "staging", "production"] as const;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const promoteOldestAdmin = args.includes("--promote-oldest-admin");
  const asJson = args.includes("--json");
  const target = process.env.RBAC_MIGRATION_TARGET as (typeof TARGETS)[number] | undefined;
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const project = process.env.NEXT_PUBLIC_APPWRITE_PROJECT;

  if (!target || !TARGETS.includes(target)) {
    throw new Error(`Set RBAC_MIGRATION_TARGET to one of: ${TARGETS.join(", ")}.`);
  }
  if (!endpoint || !project || !process.env.NEXT_APPWRITE_KEY) {
    throw new Error("NEXT_PUBLIC_APPWRITE_ENDPOINT, NEXT_PUBLIC_APPWRITE_PROJECT and NEXT_APPWRITE_KEY are required.");
  }
  console.log(`Target: ${target.toUpperCase()}  endpoint=${endpoint}  project=${project}  mode=${apply ? "APPLY" : "dry run"}`);
  if (apply && target === "production" && !args.includes(`--confirm-production=${project}`)) {
    throw new Error(`Refusing to write to production without --confirm-production=${project}.`);
  }

  const ids: MigrationIds = {
    databaseId: process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID!,
    workspacesId: process.env.NEXT_PUBLIC_APPWRITE_WORKSPACES_ID!,
    membersId: process.env.NEXT_PUBLIC_APPWRITE_MEMBERS_ID!,
    projectsId: process.env.NEXT_PUBLIC_APPWRITE_PROJECTS_ID!,
    projectMembersId: process.env.NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID || undefined,
  };
  const databases = new Databases(new Client().setEndpoint(endpoint).setProject(project).setKey(process.env.NEXT_APPWRITE_KEY));

  const plan = await planRbacMigration(databases, ids, { promoteOldestAdmin });
  if (asJson) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(`Scanned ${plan.workspaces} workspace(s), ${plan.members} member(s).`);
    for (const s of plan.steps) {
      console.log(`  ${s.kind === "STORE_OWNER" ? "store OWNER for creator" : "PROMOTE oldest admin to OWNER"}: workspace "${s.workspaceName}" (${s.workspaceId}), member ${s.memberId}`);
    }
    for (const i of plan.issues) console.log(`  ! ${i.kind}: ${JSON.stringify(i)}`);
    if (!plan.steps.length) console.log("  Nothing to change.");
  }

  if (!apply) {
    console.log("Dry run: nothing was written. Re-run with --apply to make these changes.");
    return;
  }
  const done = await applyRbacMigration(databases, ids, plan);
  console.log(`Applied ${done.length} change(s). Rollback: set those members' role back to ADMIN (listed above).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
