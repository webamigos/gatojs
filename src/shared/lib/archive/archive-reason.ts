export const ARCHIVE_REASON_MAX_LENGTH = 1_000;

const ONLY_INVISIBLE = /^[\s\p{Cc}\p{Default_Ignorable_Code_Point}]*$/u;

export type ArchiveReasonRule = "required" | "optional";

export type CheckedArchiveReason = { reason: string | null } | { code: string };

// WHY: Postgres cannot store a null character or half of a surrogate pair.
export function isStorableReason(text: string): boolean {
  return text.isWellFormed() && !text.includes("\u0000");
}

export function checkArchiveReason(
  rule: ArchiveReasonRule | undefined,
  text: string | undefined,
): CheckedArchiveReason {
  if (rule === undefined) {
    return { reason: null };
  }
  const reason = (text ?? "").trim();
  if (ONLY_INVISIBLE.test(reason)) {
    return rule === "required"
      ? { code: "core.archive-reason-required" }
      : { reason: null };
  }
  return reason.length > ARCHIVE_REASON_MAX_LENGTH
    ? { code: "core.archive-reason-too-long" }
    : { reason };
}
