import "server-only";

import { Query, type Databases, type Models, type Users } from "node-appwrite";

import { DATABASE_ID } from "@/config";

import { isAppwriteNotFound } from "./errors";

/** Appwrite rejects queries with more than 100 values. */
export const MAX_QUERY_VALUES = 100;
const PAGE_SIZE = 100;
/** Hard stop so a runaway loop can never spin forever. */
const MAX_PAGES = 200;

/** Get a document, or `null` when it does not exist (instead of throwing). */
export async function getDocumentOrNull<T extends Models.Document>(
  databases: Databases,
  collectionId: string,
  documentId: string,
): Promise<T | null> {
  try {
    return await databases.getDocument<T>(DATABASE_ID, collectionId, documentId);
  } catch (error) {
    if (isAppwriteNotFound(error)) return null;
    throw error;
  }
}

/**
 * List every document matching `queries`, following cursors page by page.
 * Appwrite returns only 25 documents when no limit is given, which silently
 * truncated cascades and analytics before.
 */
export async function listAllDocuments<T extends Models.Document>(
  databases: Databases,
  collectionId: string,
  queries: string[] = [],
): Promise<T[]> {
  const documents: T[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const pageQueries = [...queries, Query.limit(PAGE_SIZE)];
    if (cursor) pageQueries.push(Query.cursorAfter(cursor));

    const result = await databases.listDocuments<T>(DATABASE_ID, collectionId, pageQueries);
    documents.push(...result.documents);

    if (result.documents.length < PAGE_SIZE) return documents;
    cursor = result.documents[result.documents.length - 1].$id;
  }

  throw new Error(`listAllDocuments: more than ${MAX_PAGES * PAGE_SIZE} documents in ${collectionId}`);
}

/**
 * Like listAllDocuments, but stops after `cap` documents. Returns the real
 * total (from Appwrite) and whether the result was cut off, so a view can say
 * "showing the first N of M" instead of silently loading everything.
 */
export async function listDocumentsUpTo<T extends Models.Document>(
  databases: Databases,
  collectionId: string,
  queries: string[],
  cap: number,
): Promise<{ documents: T[]; total: number; truncated: boolean }> {
  const documents: T[] = [];
  let cursor: string | undefined;
  let total = 0;
  while (documents.length < cap) {
    const pageQueries = [...queries, Query.limit(Math.min(PAGE_SIZE, cap - documents.length))];
    if (cursor) pageQueries.push(Query.cursorAfter(cursor));
    const result = await databases.listDocuments<T>(DATABASE_ID, collectionId, pageQueries);
    total = result.total;
    documents.push(...result.documents);
    if (result.documents.length === 0 || documents.length >= total) break;
    cursor = result.documents[result.documents.length - 1].$id;
  }
  return { documents, total, truncated: total > documents.length };
}

/** Fetch documents by ID in batches of 100 (Appwrite's per-query value limit). */
export async function getDocumentsByIds<T extends Models.Document>(
  databases: Databases,
  collectionId: string,
  ids: Array<string | null | undefined>,
): Promise<T[]> {
  const unique = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (unique.length === 0) return [];

  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += MAX_QUERY_VALUES) {
    batches.push(unique.slice(i, i + MAX_QUERY_VALUES));
  }

  const results = await Promise.all(
    batches.map((batch) =>
      databases.listDocuments<T>(DATABASE_ID, collectionId, [
        Query.equal("$id", batch),
        Query.limit(batch.length),
      ]),
    ),
  );

  return results.flatMap((r) => r.documents);
}

/**
 * Delete every document matching `queries`. Re-lists until nothing is left,
 * so documents created while the delete is running are also removed.
 * Already-deleted documents (404) are ignored, which makes it safe to retry.
 */
export async function deleteAllDocuments(
  databases: Databases,
  collectionId: string,
  queries: string[],
): Promise<number> {
  let deleted = 0;

  for (let round = 0; round < MAX_PAGES; round++) {
    const page = await databases.listDocuments(DATABASE_ID, collectionId, [
      ...queries,
      Query.limit(PAGE_SIZE),
    ]);

    if (page.documents.length === 0) return deleted;

    for (const doc of page.documents) {
      try {
        await databases.deleteDocument(DATABASE_ID, collectionId, doc.$id);
        deleted++;
      } catch (error) {
        if (!isAppwriteNotFound(error)) throw error;
      }
    }
  }

  throw new Error(`deleteAllDocuments: too many documents in ${collectionId}`);
}

export interface UserSummary {
  name: string;
  email: string;
}

/**
 * Resolve user names for a list of user IDs. A missing (deleted) user is
 * reported as "Unknown user" instead of failing the whole request.
 */
export async function getUserSummaries(
  users: Users,
  userIds: string[],
): Promise<Map<string, UserSummary>> {
  const map = new Map<string, UserSummary>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));

  await Promise.all(
    unique.map(async (userId) => {
      try {
        const user = await users.get(userId);
        map.set(userId, { name: user.name || user.email, email: user.email });
      } catch (error) {
        if (!isAppwriteNotFound(error)) throw error;
        map.set(userId, { name: "Unknown user", email: "" });
      }
    }),
  );

  return map;
}
