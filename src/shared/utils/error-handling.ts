import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { WorkerUnavailableError } from "@/shared/lib/jobs/worker-unavailable-error";
import { logger } from "@/shared/lib/logger";
import { ModuleDisabledError } from "@/shared/lib/modules/module-disabled-error";
import type { OperationResult } from "@/shared/types/common";

export class DomainError extends Error {
  name = "DomainError";
  code?: string;

  constructor(message: string, options?: ErrorOptions & { code?: string }) {
    super(message, options);
    this.code = options?.code;
  }
}

const ACCESS_DENIED_CODE = "core.denied";

type CommandFallback = string | { code: string };

function fallbackResult(fallback: CommandFallback): OperationResult<never> {
  return typeof fallback === "string"
    ? { success: false, error: fallback }
    : { success: false, code: fallback.code, error: fallback.code };
}

function fallbackLabel(fallback: CommandFallback): string {
  return typeof fallback === "string" ? fallback : fallback.code;
}

function isNextRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export function handleCommandError(
  error: unknown,
  fallback: CommandFallback,
  unexpectedErrorAttributes: Record<string, unknown> = {},
): OperationResult<never> {
  if (isNextRedirect(error)) {
    throw error;
  }
  if (error instanceof WorkerUnavailableError) {
    throw error;
  }
  if (error instanceof DomainError) {
    logger.info(fallbackLabel(fallback), { err: error });
    return error.code === undefined
      ? { success: false, error: error.message }
      : { success: false, code: error.code, error: error.code };
  }
  if (error instanceof ServiceCallError) {
    logger.info(fallbackLabel(fallback), { err: error });
    return { success: false, code: error.code, error: error.code };
  }
  if (error instanceof ModuleAccessDeniedError) {
    logger.info(fallbackLabel(fallback), { err: error });
    return {
      success: false,
      code: ACCESS_DENIED_CODE,
      error: ACCESS_DENIED_CODE,
    };
  }
  if (error instanceof ModuleDisabledError) {
    logger.warn(fallbackLabel(fallback), { err: error });
    return fallbackResult(fallback);
  }
  logger.error(fallbackLabel(fallback), {
    err: error,
    ...unexpectedErrorAttributes,
  });
  return fallbackResult(fallback);
}
