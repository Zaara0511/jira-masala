import { IMAGE_ACCEPT, MAX_IMAGE_BYTES } from "@/lib/limits";

const ALLOWED = IMAGE_ACCEPT.split(",");

/**
 * Client-side pre-check for icon uploads (BUG-16). The server re-validates
 * everything, including the file's magic bytes; this only gives fast feedback.
 * Returns an error message, or null when the file looks acceptable.
 */
export function checkImageFile(file: File): string | null {
  if (!ALLOWED.includes(file.type)) {
    return "Only PNG, JPEG, GIF or WebP images are allowed";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "Image must be 1 MB or smaller";
  }
  return null;
}
