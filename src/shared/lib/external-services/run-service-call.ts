import type { ExternalServiceEnv } from "@gatojs/env";
import type { z } from "zod";
import type { ServiceContext } from "./caller-context";
import type { ExternalServiceDefinition } from "./define-external-service";
import { reportServiceCall, type ServiceCallProblem } from "./observe";
import type { ResponseProblem } from "./response-body";
import {
  errorForMissingConfiguration,
  errorForTransport,
  errorForUnexpectedBody,
  transportProblem,
  withoutRetry,
} from "./response-error";
import { isRepeatable } from "./retry-policy";
import type { ServiceCallError } from "./service-call-error";
import type { ServiceRequest, ServiceResponse } from "./service-request";
import {
  transportOverrideFor,
  type TransportOverride,
} from "./transport-override";

export interface ServiceCall<R extends z.ZodType | null> {
  definition: ExternalServiceDefinition;
  context: ServiceContext;
  request: ServiceRequest<R>;
  signal: AbortSignal | undefined;
}

export interface Failure {
  ok: false;
  error: ServiceCallError;
  problem?: ServiceCallProblem;
  retryAfter?: string;
}

export type AttemptResult<T> = { ok: true; status: number; value: T } | Failure;

export interface CallEnding<T> {
  result: AttemptResult<T>;
  attempts: number;
  requestId: string | null;
}

export interface ServiceConnection {
  env: ExternalServiceEnv;
  override: TransportOverride | undefined;
  startedAt: number;
}

export function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

export function transportFailure(service: string, error: unknown): Failure {
  return {
    ok: false,
    error: errorForTransport(service, error),
    problem: transportProblem(error),
  };
}

export function unexpectedBody(
  service: string,
  status: number,
  problem: ResponseProblem,
): Failure {
  return {
    ok: false,
    error: errorForUnexpectedBody(service, status),
    problem,
  };
}

function notConfigured(service: string): CallEnding<never> {
  return {
    result: {
      ok: false,
      error: errorForMissingConfiguration(service),
      problem: "not-configured",
    },
    attempts: 0,
    requestId: null,
  };
}

function report<R extends z.ZodType | null>(
  { context, request }: ServiceCall<R>,
  { result, attempts, requestId }: CallEnding<ServiceResponse<R>>,
  startedAt: number,
): void {
  const { actor } = context;
  const answer = result.ok
    ? { status: result.status, code: null, problem: null }
    : {
        status: result.error.status,
        code: result.error.code,
        problem: result.problem ?? null,
      };

  reportServiceCall({
    service: context.service,
    method: request.method,
    path: request.path,
    ...answer,
    attempts,
    durationMs: Math.round(performance.now() - startedAt),
    requestId,
    organizationId: context.organizationId,
    actorUserId: actor.type === "user" ? actor.userId : null,
  });
}

export async function runServiceCall<R extends z.ZodType | null>(
  call: ServiceCall<R>,
  send: (
    call: ServiceCall<R>,
    connection: ServiceConnection,
  ) => Promise<CallEnding<ServiceResponse<R>>>,
): Promise<ServiceResponse<R>> {
  const { definition, request, signal } = call;
  // WHY: the caller can change its request object while the call is running.
  const mayRepeatLater = isRepeatable(request);
  const startedAt = performance.now();
  const override = transportOverrideFor(definition.id);
  const env = override === undefined ? definition.env() : override.env;
  const ending =
    env === null
      ? notConfigured(definition.id)
      : await send(call, { env, override, startedAt });

  if (!ending.result.ok) {
    // WHY: an aborted call is not a failure of the service; the caller gets its own abort reason and no log.
    signal?.throwIfAborted();
  }

  report(call, ending, startedAt);

  if (!ending.result.ok) {
    const { error } = ending.result;
    throw mayRepeatLater ? error : withoutRetry(error);
  }

  return ending.result.value;
}
