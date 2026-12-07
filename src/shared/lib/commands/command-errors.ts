import { getTranslations } from "next-intl/server";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { DomainError } from "@/shared/utils/error-handling";
import { isDeclaredCodeShape } from "./error-code-shape";

export { isDeclaredCodeShape };

export type WithTextError<R> = Omit<R, "error"> & { error?: string };

export function failure(code: string): OperationResult<never> {
  return { success: false, code, error: code };
}

export function codedError(code: string): DomainError {
  return new DomainError(code, { code });
}

export async function resolveCommandResult<R extends OperationResult<unknown>>(
  result: R,
): Promise<WithTextError<R>> {
  const { code } = result;
  if (code === undefined) {
    return result;
  }
  const withCodeText = { ...result, error: result.error ?? code };
  const separator = code.indexOf(".");
  const namespace = code.slice(0, separator);
  const key = `errors.${code.slice(separator + 1)}`;
  try {
    const t = await getTranslations(namespace as never);
    if (!(t as { has(key: string): boolean }).has(key)) {
      logger.error(`Missing error message for code ${code}`, { code });
      return withCodeText;
    }
    return { ...result, error: (t as (key: string) => string)(key) };
  } catch (error) {
    logger.error(`Could not translate error code ${code}`, {
      code,
      err: error,
    });
    return withCodeText;
  }
}

export const translateActionResult = resolveCommandResult;
