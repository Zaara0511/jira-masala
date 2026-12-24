import { Query, type Databases } from "node-appwrite";

import { dateKeyToStorage, toDateKey } from "../src/lib/dates";

export async function normalizeDueDates(databases: Databases, { apply }: { apply: boolean }) {
  const db = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID!;
  const tasks = process.env.NEXT_PUBLIC_APPWRITE_TASKS_ID!;
  const changes: Array<{ id: string; from: string; to: string }> = [];
  let cursor: string | undefined;

  for (;;) {
    const queries = [Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await databases.listDocuments(db, tasks, queries);

    for (const doc of page.documents) {
      const from = doc.dueDate as string | undefined;
      const key = toDateKey(from);
      if (!from || !key) continue;
      const to = dateKeyToStorage(key);
      if (Date.parse(from) === Date.parse(to)) continue;
      changes.push({ id: doc.$id, from, to });
      if (apply) await databases.updateDocument(db, tasks, doc.$id, { dueDate: to });
    }

    if (page.documents.length < 100) return changes;
    cursor = page.documents[page.documents.length - 1].$id;
  }
}
