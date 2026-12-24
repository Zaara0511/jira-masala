/**
 * One-off migration for POT-02: rewrite legacy due dates (the picker's local
 * midnight stored as an instant, e.g. 2026-12-16T18:30:00Z for Dec 17 in IST)
 * to the canonical form, UTC midnight of the intended day.
 *
 *   npx tsx scripts/normalize-due-dates.ts            # dry run
 *   npx tsx scripts/normalize-due-dates.ts --apply    # write changes
 *
 * The app already reads legacy values correctly; this only makes the stored
 * data uniform so other tools (exports, the Appwrite console) agree.
 */
import { Client, Databases } from "node-appwrite";

import { normalizeDueDates } from "./due-dates";

async function main() {
  const client = new Client()
    .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!)
    .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!)
    .setKey(process.env.NEXT_APPWRITE_KEY!);
  const apply = process.argv.includes("--apply");
  const changes = await normalizeDueDates(new Databases(client), { apply });
  for (const c of changes) console.log(`${c.id}: ${c.from} -> ${c.to}`);
  console.log(`${changes.length} due date(s) ${apply ? "rewritten" : "would be rewritten (dry run)"}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
