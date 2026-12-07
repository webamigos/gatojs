export const UPLOADS_ERROR_CODES = [
  "uploads.delete-failed",
  "uploads.delete-denied",
] as const;

export type UploadsErrorCode = (typeof UPLOADS_ERROR_CODES)[number];
