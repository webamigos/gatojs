export const UPLOADS_ERROR_CODES = [
  "uploads.delete-failed",
  "uploads.delete-denied",
  "uploads.not-found",
  "uploads.invalid-input",
  "uploads.unknown-purpose",
  "uploads.empty",
  "uploads.too-large",
  "uploads.unsupported-type",
  "uploads.invalid-image",
  "uploads.incomplete",
  "uploads.exists",
  "uploads.resize-unavailable",
  "uploads.storage-failed",
] as const;

export type UploadsErrorCode = (typeof UPLOADS_ERROR_CODES)[number];
