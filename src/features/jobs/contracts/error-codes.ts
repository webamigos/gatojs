export const JOBS_ERROR_CODES = [
  "jobs.unknown-job",
  "jobs.job-not-found",
  "jobs.job-not-failed",
  "jobs.schedule-disabled",
  "jobs.organization-switched",
  "jobs.run-now-failed",
  "jobs.run-now-denied",
  "jobs.retry-failed",
  "jobs.retry-denied",
  "jobs.devtools-overview-failed",
] as const;

export type JobsErrorCode = (typeof JOBS_ERROR_CODES)[number];
