export const FAILED_REASON_MAX_LENGTH = 500;

export function truncateFailedReason(
  reason: string | null | undefined,
): string {
  return (reason ?? "").slice(0, FAILED_REASON_MAX_LENGTH);
}
