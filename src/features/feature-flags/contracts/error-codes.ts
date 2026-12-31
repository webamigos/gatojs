export const FEATURE_FLAGS_ERROR_CODES = [
  "feature-flags.unknown-flag",
  "feature-flags.note-required",
  "feature-flags.organization-missing",
  "feature-flags.still-in-code",
  "feature-flags.change-failed",
  "feature-flags.devtools-failed",
] as const;

export type FeatureFlagsErrorCode = (typeof FEATURE_FLAGS_ERROR_CODES)[number];
