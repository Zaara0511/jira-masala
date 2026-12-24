/**
 * What to send for the icon when saving an edit form.
 *
 * The form value is the original URL string until the user changes it, a
 * File after "Upload Image", and null after "Remove Image". Only real changes
 * are sent, so renaming a workspace or project keeps its icon:
 *   - File                  → the File (replace the icon)
 *   - null / ""             → "" (remove the icon)
 *   - unchanged URL string  → undefined (field omitted: keep the icon)
 */
export function imageFieldForSubmit(
  value: File | string | null | undefined,
  originalUrl: string | null | undefined,
): File | "" | undefined {
  if (value instanceof File) return value;
  if (value === null || value === "") return originalUrl ? "" : undefined;
  return undefined;
}
