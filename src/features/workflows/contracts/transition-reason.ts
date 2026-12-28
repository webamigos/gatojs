import {
  ARCHIVE_REASON_MAX_LENGTH,
  checkArchiveReason,
  isStorableReason,
  type ArchiveReasonRule,
} from "@/shared/lib/archive/archive-reason";

export const REASON_MAX_LENGTH = ARCHIVE_REASON_MAX_LENGTH;

export type CheckedReason = { reason: string | null } | { code: string };

const CODES_OF_THE_ARCHIVE: ReadonlyMap<string, string> = new Map([
  ["core.archive-reason-required", "workflows.reason-required"],
  ["core.archive-reason-too-long", "workflows.reason-too-long"],
]);

export function checkTransitionReason(
  rule: ArchiveReasonRule | undefined,
  text = "",
): CheckedReason {
  if (rule !== undefined && !isStorableReason(text)) {
    return { code: "core.invalid-input" };
  }
  const checked = checkArchiveReason(rule, text);
  return "code" in checked
    ? { code: CODES_OF_THE_ARCHIVE.get(checked.code) ?? checked.code }
    : checked;
}
