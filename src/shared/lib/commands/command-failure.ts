import type { OperationResult } from "@/shared/types/common";

export function failure(code: string): OperationResult<never> {
  return { success: false, code, error: code };
}
