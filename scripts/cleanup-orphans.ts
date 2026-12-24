/**
 * Find (and optionally delete) records orphaned by the old, non-cascading
 * workspace/project/story deletes (BUG-02, BUG-03, POT-09).
 *
 * Usage (needs the same env vars as the app, including NEXT_APPWRITE_KEY):
 *   npx tsx scripts/cleanup-orphans.ts            # dry run: report only
 *   npx tsx scripts/cleanup-orphans.ts --delete   # delete what was found
 *
 * Run it once after deploying the cascade fixes.
 */
import { Client, Databases, type Models } from "node-appwrite";

import { findOrphans, deleteOrphans } from "./orphans";

async function main() {
  const required = [
    "NEXT_PUBLIC_APPWRITE_ENDPOINT",
    "NEXT_PUBLIC_APPWRITE_PROJECT",
    "NEXT_APPWRITE_KEY",
    "NEXT_PUBLIC_APPWRITE_DATABASE_ID",
  ];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing env vars: ${missing.join(", ")}`);
    process.exit(1);
  }

  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!)
    .setKey(process.env.NEXT_APPWRITE_KEY!);
  const databases = new Databases(client);

  const orphans = await findOrphans(databases);
  for (const [collection, docs] of Object.entries(orphans)) {
    console.log(`${collection}: ${docs.length} orphaned`);
    for (const d of docs as Models.Document[]) console.log(`  - ${d.$id}`);
  }

  if (process.argv.includes("--delete")) {
    const deleted = await deleteOrphans(databases, orphans);
    console.log(`Deleted ${deleted} documents.`);
  } else {
    console.log("Dry run. Re-run with --delete to remove them.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
