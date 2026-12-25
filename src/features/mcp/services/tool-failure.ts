import { createTranslator } from "next-intl";
import { defaultLocale } from "@/i18n/config";
import { loadMessages } from "@/i18n/load-messages";
import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { logger } from "@/shared/lib/logger";
import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import { DomainError } from "@/shared/utils/error-handling";
import { callCorrelationId } from "./call-correlation-id";

export interface ToolFailure {
  text: string;
  outcome: CallOutcome;
}

const NOT_AVAILABLE = "This tool is not available to you in this organization";

async function translatedCode(code: string): Promise<string> {
  const [namespace, ...name] = code.split(".");
  const translate = createTranslator({
    locale: defaultLocale,
    messages: await loadMessages(defaultLocale),
    onError: (error) => {
      throw error;
    },
  });
  return translate(`${namespace}.errors.${name.join(".")}` as never);
}

function unexpectedFailure(tool: string, error: unknown): ToolFailure {
  const correlationId = callCorrelationId();
  logger.error("[MCP] Tool failed", { correlationId, tool, error });
  return {
    text: `The operation failed. Reference: ${correlationId}`,
    outcome: "error",
  };
}

async function domainFailure(tool: string, code: string): Promise<ToolFailure> {
  try {
    const text = await translatedCode(code);
    logger.info("[MCP] Tool ended with an error for the user", {
      correlationId: callCorrelationId(),
      tool,
      code,
    });
    return { text, outcome: "failed" };
  } catch (error) {
    return unexpectedFailure(tool, error);
  }
}

// WHY: the SDK would send the message of any error to the model, so only these texts leave the app.
export async function toolFailureOf(
  tool: string,
  error: unknown,
): Promise<ToolFailure> {
  if (
    error instanceof ModuleAccessDeniedError ||
    error instanceof NoOrganizationError
  ) {
    logger.info("[MCP] Tool refused the caller", {
      correlationId: callCorrelationId(),
      tool,
    });
    return { text: NOT_AVAILABLE, outcome: "denied" };
  }
  return error instanceof DomainError && error.code !== undefined
    ? domainFailure(tool, error.code)
    : unexpectedFailure(tool, error);
}
