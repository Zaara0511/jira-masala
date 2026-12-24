/**
 * Field limits shared by the client forms and the server schemas (BUG-13).
 * Kept in one place so the UI and the API can never disagree.
 */
export const MAX_WORKSPACE_NAME = 64;
export const MAX_PROJECT_NAME = 64;
export const MAX_STORY_NAME = 200;
export const MAX_STORY_DESCRIPTION = 5000;
export const MAX_USER_NAME = 128;
export const MIN_PASSWORD = 8;
/** Appwrite's own maximum password length. */
export const MAX_PASSWORD = 256;
export const MAX_EMAIL = 320;

/** Workspace / project icon upload limit (the UI advertises "max 1 MB"). */
export const MAX_IMAGE_BYTES = 1024 * 1024;
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
