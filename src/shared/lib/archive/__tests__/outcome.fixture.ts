import type { OperationResult } from "@/shared/types/common";
import { DomainError } from "@/shared/utils/error-handling";

// WHY: runCommand gives a person the same answer for a returned failure and for a coded error.
export async function refusalCode(
  run: Promise<OperationResult<unknown>>,
): Promise<string | undefined> {
  try {
    const result = await run;
    return result.success ? "no refusal" : result.code;
  } catch (error) {
    if (error instanceof DomainError) {
      return error.code;
    }
    throw error;
  }
}
