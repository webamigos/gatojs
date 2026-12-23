import { randomUUID } from "node:crypto";
import type { ExternalServiceEnv } from "@gatojs/env";
import type { z } from "zod";
import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";
import {
  sendOutbound,
  type OutboundAnswer,
  type OutboundLimits,
  type OutboundRequest,
} from "@/shared/lib/outbound/transport";
import type { ServiceContext } from "./caller-context";
import type { ExternalServiceDefinition } from "./define-external-service";
import { reportServiceCall, type ServiceCallProblem } from "./observe";
import { prepareRequest, signRequest } from "./prepared-request";
import { parseResponse } from "./response-body";
import {
  errorForMissingConfiguration,
  errorForStatus,
  errorForTransport,
  errorForUnexpectedBody,
  transportProblem,
} from "./response-error";
import { mayRepeat, waitBeforeRetryMs } from "./retry-policy";
import type { ServiceCallError } from "./service-call-error";
import type { ServiceRequest, ServiceResponse } from "./service-request";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;
const CONNECT_TIMEOUT_MS = 5_000;

export interface ServiceCall<R extends z.ZodType | null> {
  definition: ExternalServiceDefinition;
  context: ServiceContext;
  request: ServiceRequest<R>;
  signal: AbortSignal | undefined;
}

interface Failure {
  ok: false;
  error: ServiceCallError;
  problem?: ServiceCallProblem;
  retryAfter?: string;
}

type AttemptResult<T> = { ok: true; status: number; value: T } | Failure;

interface CallEnding<T> {
  result: AttemptResult<T>;
  attempts: number;
  requestId: string | null;
}

function callTimeoutMs<R extends z.ZodType | null>({
  definition,
  request,
}: ServiceCall<R>): number {
  const serviceLimit = definition.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return Math.min(serviceLimit, request.timeoutMs ?? serviceLimit);
}

function attemptLimits(
  definition: ExternalServiceDefinition,
  remainingMs: number,
): OutboundLimits {
  return {
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    totalTimeoutMs: Math.min(
      definition.attemptTimeoutMs ?? remainingMs,
      remainingMs,
    ),
    maxResponseBytes: definition.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
  };
}

async function readAnswer<R extends z.ZodType | null>(
  { definition, request }: ServiceCall<R>,
  { status, headers, body }: OutboundAnswer,
): Promise<AttemptResult<ServiceResponse<R>>> {
  const isSuccess = status >= 200 && status < 300;
  if (!isSuccess) {
    return {
      ok: false,
      error: errorForStatus(definition.id, status, body, request.errors ?? {}),
      retryAfter: headers["retry-after"],
    };
  }

  const parsed = await parseResponse(request.response, body);
  return parsed.ok
    ? { ok: true, status, value: parsed.value }
    : { ok: false, error: errorForUnexpectedBody(definition.id, status) };
}

async function sendOnce<R extends z.ZodType | null>(
  call: ServiceCall<R>,
  request: OutboundRequest,
  remainingMs: number,
): Promise<AttemptResult<ServiceResponse<R>>> {
  const { definition } = call;
  let answer: OutboundAnswer;

  try {
    answer = await sendOutbound(
      request,
      attemptLimits(definition, remainingMs),
      operatorAddressPolicy(),
    );
  } catch (error) {
    return {
      ok: false,
      error: errorForTransport(definition.id, error),
      problem: transportProblem(error),
    };
  }

  return readAnswer(call, answer);
}

function waitFor(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();

    const stopWaiting = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stopWaiting);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stopWaiting, { once: true });
  });
}

async function sendWithRetries<R extends z.ZodType | null>(
  call: ServiceCall<R>,
  env: ExternalServiceEnv,
  startedAt: number,
): Promise<CallEnding<ServiceResponse<R>>> {
  const prepared = prepareRequest(call, env);
  const canRepeat = mayRepeat(call.request);
  const deadline = startedAt + callTimeoutMs(call);
  const remainingMs = () => deadline - performance.now();

  for (let attempts = 1; ; attempts += 1) {
    const requestId = randomUUID();
    const signed = signRequest(prepared, requestId);
    const result = await sendOnce(call, signed, remainingMs());
    if (result.ok || !canRepeat) {
      return { result, attempts, requestId };
    }

    const { error, problem, retryAfter } = result;
    const waitMs = waitBeforeRetryMs({
      attempt: attempts,
      failure: { status: error.status, problem, retryAfter },
      remainingMs: remainingMs(),
    });
    if (waitMs === null) {
      return { result, attempts, requestId };
    }

    await waitFor(waitMs, call.signal);
  }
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

export async function callService<R extends z.ZodType | null>(
  call: ServiceCall<R>,
): Promise<ServiceResponse<R>> {
  const { definition, signal } = call;
  const startedAt = performance.now();
  const env = definition.env();
  const ending =
    env === null
      ? notConfigured(definition.id)
      : await sendWithRetries(call, env, startedAt);

  if (!ending.result.ok) {
    // WHY: an aborted call is not a failure of the service; the caller gets its own abort reason and no log.
    signal?.throwIfAborted();
  }

  report(call, ending, startedAt);

  if (!ending.result.ok) {
    throw ending.result.error;
  }

  return ending.result.value;
}
