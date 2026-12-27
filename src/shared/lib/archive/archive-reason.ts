export const ARCHIVE_REASON_MAX_LENGTH = 1_000;

export type ArchiveReasonRule = "required" | "optional";

export type CheckedArchiveReason = { reason: string | null } | { code: string };

export function checkArchiveReason(
  rule: ArchiveReasonRule | undefined,
  text: string | undefined,
): CheckedArchiveReason {
  if (rule === undefined) {
    return { reason: null };
  }
  const reason = (text ?? "").trim();
  if (reason === "") {
    return rule === "required"
      ? { code: "core.archive-reason-required" }
      : { reason: null };
  }
  return reason.length > ARCHIVE_REASON_MAX_LENGTH
    ? { code: "core.archive-reason-too-long" }
    : { reason };
}
