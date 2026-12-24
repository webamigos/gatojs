import { DomainError } from "@/shared/utils/error-handling";
import type { Numbering } from "../define-numbering";
import {
  raiseCounter,
  type NumberingContext,
  type NumberingTransaction,
} from "./counter";
import { MAX_NUMBER_LENGTH, parseNumber } from "./number-format";

function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

function isOneLineOfText(text: string): boolean {
  return (
    text.length <= MAX_NUMBER_LENGTH &&
    /^.+$/.test(text) &&
    !text.includes("\0")
  );
}

export async function claimNumber(
  tx: NumberingTransaction,
  { organizationId }: NumberingContext,
  numbering: Numbering,
  text: string,
): Promise<{ number: string; value: number | null; skipped: number }> {
  if (numbering.manual === undefined) {
    throw refusal("numbering.manual-not-allowed");
  }
  const number = text.trim();
  const parsed = parseNumber(numbering, number);
  if (
    !isOneLineOfText(number) ||
    (parsed === null && numbering.manual === "format")
  ) {
    throw refusal("numbering.number-invalid");
  }
  if (parsed === null) {
    return { number, value: null, skipped: 0 };
  }
  const { value, period } = parsed;
  const { previous } = await raiseCounter(
    tx,
    { organizationId, key: numbering.key, period },
    value,
  );
  return { number, value, skipped: Math.max(0, value - previous - 1) };
}
