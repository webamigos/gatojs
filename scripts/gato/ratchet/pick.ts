import type { SkipFile } from "./brakes";
import type { Candidate } from "./sources";

export type ReasonKind = "equivalent" | "log" | "config" | "killable";

export function classifyReason(reason: string): ReasonKind {
  if (/^equivalent/i.test(reason)) {
    return "equivalent";
  }
  if (/\blog\b/i.test(reason)) {
    return "log";
  }
  if (/\bconfig\b/i.test(reason)) {
    return "config";
  }
  return "killable";
}

function compareCandidates(left: Candidate, right: Candidate): number {
  return (
    Number(right.killable) - Number(left.killable) ||
    Number(right.securitySensitive) - Number(left.securitySensitive) ||
    left.cost - right.cost ||
    right.ageDays - left.ageDays
  );
}

export function rankCandidates(candidates: Candidate[]): Candidate[] {
  return [...candidates].sort(compareCandidates);
}

export function excludeSkipped(
  candidates: Candidate[],
  skip: SkipFile,
): Candidate[] {
  return candidates.filter((candidate) => !skip.skipped.includes(candidate.id));
}
