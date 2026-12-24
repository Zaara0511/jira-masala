/**
 * Database fields that belong to optional features. A feature is switched on
 * by its collection ID setting; when it is off, its collections and
 * attributes may not exist in Appwrite at all. The emulator can simulate
 * that (see AppwriteEmulator.missingSchema): any request that touches them
 * fails as real Appwrite would, which proves the app never sends them.
 */
export interface MissingSchema {
  collections: string[];
  attributes: Record<string, string[]>;
}

export const FEATURE_SCHEMA: Record<string, MissingSchema> = {
  sprints: { collections: ["sprints"], attributes: { tasks: ["sprintId"] } },
  epics: { collections: ["epics"], attributes: { tasks: ["epicId"] } },
};

export const ALL_FEATURES = Object.keys(FEATURE_SCHEMA);

/** The schema that is missing when only `enabled` features are set up. */
export function missingSchemaFor(enabled: string[]): MissingSchema | null {
  const missing: MissingSchema = { collections: [], attributes: {} };
  for (const [feature, schema] of Object.entries(FEATURE_SCHEMA)) {
    if (enabled.includes(feature)) continue;
    missing.collections.push(...schema.collections);
    for (const [collection, attrs] of Object.entries(schema.attributes)) {
      missing.attributes[collection] = [...(missing.attributes[collection] ?? []), ...attrs];
    }
  }
  return missing.collections.length || Object.keys(missing.attributes).length ? missing : null;
}

/** "all" (default), "none", or a comma-separated list of feature names. */
export function parseFeatures(value: string | undefined): string[] {
  if (!value || value === "all") return [...ALL_FEATURES];
  if (value === "none") return [];
  return value.split(",").map((s) => s.trim()).filter((s) => ALL_FEATURES.includes(s));
}
