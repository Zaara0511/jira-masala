import "server-only";

import { ID, type Storage } from "node-appwrite";

import { IMAGES_BUCKET_ID } from "@/config";
import { MAX_IMAGE_BYTES } from "@/lib/limits";

import { ApiError, badRequest } from "./errors";

/**
 * Server-side validation for workspace and project icons (BUG-16).
 *
 * - Only PNG, JPEG, GIF and WebP raster images are accepted.
 * - SVG is rejected outright: it can carry script, and the bucket serves
 *   files publicly with their declared content type. Sanitising SVG safely
 *   needs a full XML sanitiser, which is out of proportion for an avatar.
 * - The declared MIME type must match the file's magic bytes, so a text file
 *   renamed to .png is refused.
 * - Files larger than 1 MB (the limit the UI advertises) are refused.
 */

const SIGNATURES: Array<{ mime: string; test: (b: Uint8Array) => boolean }> = [
  { mime: "image/png", test: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  { mime: "image/jpeg", test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/gif", test: (b) => b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61 },
  { mime: "image/webp", test: (b) => b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
];

export const ALLOWED_IMAGE_TYPES = SIGNATURES.map((s) => s.mime);

export function detectImageType(bytes: Uint8Array): string | null {
  return SIGNATURES.find((s) => s.test(bytes))?.mime ?? null;
}

/** Validate an uploaded image and return a File whose type is the detected one. */
export async function validateImageUpload(file: File): Promise<File> {
  if (file.size === 0) {
    throw badRequest("The uploaded file is empty");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new ApiError(413, "Image must be 1 MB or smaller");
  }

  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const detected = detectImageType(header);

  if (!detected) {
    throw new ApiError(415, "Only PNG, JPEG, GIF or WebP images are allowed");
  }
  if (file.type && file.type !== detected && !(file.type === "image/jpg" && detected === "image/jpeg")) {
    throw new ApiError(415, "The file content does not match its image type");
  }

  const extension = detected.split("/")[1].replace("jpeg", "jpg");
  const safeName = `icon.${extension}`;
  return new File([await file.arrayBuffer()], safeName, { type: detected });
}

export function buildBucketFileUrl(fileId: string) {
  return `${process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT}/storage/buckets/${IMAGES_BUCKET_ID}/files/${fileId}/view?project=${process.env.NEXT_PUBLIC_APPWRITE_PROJECT}`;
}

const bucketPrefix = () =>
  `${process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT}/storage/buckets/${IMAGES_BUCKET_ID}/files/`;

/** Return the file ID if `url` points into our images bucket, else null. */
export function extractBucketFileId(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith(bucketPrefix())) return null;
  const rest = url.slice(bucketPrefix().length);
  const fileId = rest.split("/")[0];
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(fileId) ? fileId : null;
}

/**
 * Resolve the `image` form field of a create/update request into the value to
 * store:
 *   - File        → validated, uploaded, URL of the stored file
 *   - "" or null  → "" (remove the icon)
 *   - URL string  → kept only if it is the entity's current image (unchanged)
 *   - undefined   → undefined (leave unchanged)
 */
export async function resolveImageField(
  storage: Storage,
  image: File | string | null | undefined,
  /** The entity's current image. An existing URL is accepted only if it is this one (unchanged). */
  current?: string | null,
): Promise<string | undefined> {
  if (image instanceof File) {
    const safe = await validateImageUpload(image);
    const file = await storage.createFile(IMAGES_BUCKET_ID, ID.unique(), safe);
    return buildBucketFileUrl(file.$id);
  }
  if (image === undefined) return undefined;
  if (image === "" || image === null) return "";
  // G3: an existing bucket URL is kept only when it is the entity's own
  // current image. Pointing at another workspace's file would let a later
  // delete remove it.
  const fileId = extractBucketFileId(image);
  if (fileId && fileId === extractBucketFileId(current)) return current as string;
  throw badRequest("Image must be an uploaded file");
}
