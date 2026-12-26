import type { ServiceCallEntryData } from "@/shared/lib/devtools/kinds";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import type { SafeFetchErrorCode } from "@/shared/lib/outbound/safe-fetch-error";
import type { OutboundMethod } from "@/shared/lib/outbound/transport";
import type { ResponseProblem } from "./response-body";
import { isRefusedIdentity } from "./response-error";

export type ServiceCallProblem =
  SafeFetchErrorCode | ResponseProblem | "not-configured";

export interface ServiceCallOutcome {
  service: string;
  method: OutboundMethod;
  path: string;
  status: number | null;
  code: string | null;
  problem: ServiceCallProblem | null;
  attempts: number;
  durationMs: number;
  requestId: string | null;
  organizationId: string | null;
  actorUserId: string | null;
}

function needsOperator({ status, problem }: ServiceCallOutcome): boolean {
  return isRefusedIdentity(status) || problem === "not-configured";
}

function logFailedCall(outcome: ServiceCallOutcome): void {
  const level = needsOperator(outcome) ? "error" : "warn";

  logger[level]("[SERVICE] Call failed", {
    service: outcome.service,
    method: outcome.method,
    path: outcome.path,
    status: outcome.status,
    code: outcome.code,
    problem: outcome.problem,
    attempts: outcome.attempts,
    durationMs: outcome.durationMs,
    requestId: outcome.requestId,
  });
}

export interface StreamLogFields {
  service: string;
  path: string;
  requestId: string;
}

export function logSkippedEvent(fields: StreamLogFields): void {
  logger.warn("[SERVICE] Event does not fit its schema, skipped", {
    ...fields,
  });
}

export function logFailedEventHandler(
  fields: StreamLogFields,
  error: unknown,
): void {
  logger.error("[SERVICE] onEvent failed, the stream goes on", {
    ...fields,
    error,
  });
}

export function reportServiceCall(outcome: ServiceCallOutcome): void {
  devtoolsProbe.record(
    "devtools.service-call",
    (): ServiceCallEntryData => outcome,
  );

  if (outcome.code !== null) {
    logFailedCall(outcome);
  }
}
