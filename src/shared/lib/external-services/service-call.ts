import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";
import { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";
import {
  sendOutbound,
  type OutboundAnswer,
  type OutboundRequest,
} from "@/shared/lib/outbound/transport";
import { attemptLimits, callTimeoutMs } from "./call-limits";
import { prepareRequest, signRequest } from "./prepared-request";
import { parseResponse } from "./response-body";
import { errorForStatus } from "./response-error";
import { clientMayRepeat, waitBeforeRetryMs } from "./retry-policy";
import {
  isSuccess,
  runServiceCall,
  transportFailure,
  unexpectedBody,
  type AttemptResult,
  type CallEnding,
  type ServiceCall,
  type ServiceConnection,
} from "./run-service-call";
import type { ServiceResponse } from "./service-request";
import type { TransportOverride } from "./transport-override";

export async function readAnswer<R extends z.ZodType | null>(
  { definition, request }: ServiceCall<R>,
  { status, headers, body }: OutboundAnswer,
): Promise<AttemptResult<ServiceResponse<R>>> {
  if (!isSuccess(status)) {
    return {
      ok: false,
      error: errorForStatus(definition.id, status, body, request.errors ?? {}),
      retryAfter: headers["retry-after"],
    };
  }

  const parsed = await parseResponse(request.response, body);
  return parsed.ok
    ? { ok: true, status, value: parsed.value }
    : unexpectedBody(definition.id, status, parsed.problem);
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
    return transportFailure(definition.id, error);
  }

  return readAnswer(call, answer);
}

async function sendToOverride<R extends z.ZodType | null>(
  call: ServiceCall<R>,
  request: OutboundRequest,
  override: TransportOverride,
): Promise<AttemptResult<ServiceResponse<R>>> {
  const answer = override.send(request, call);

  return answer instanceof SafeFetchError
    ? transportFailure(call.definition.id, answer)
    : readAnswer(call, answer);
}

function waitFor(
  ms: number,
  signal = new AbortController().signal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();

    const stopWaiting = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stopWaiting);
      resolve();
    }, ms);
    signal.addEventListener("abort", stopWaiting, { once: true });
  });
}

async function sendWithRetries<R extends z.ZodType | null>(
  call: ServiceCall<R>,
  { env, override, startedAt }: ServiceConnection,
): Promise<CallEnding<ServiceResponse<R>>> {
  const { definition, request, signal } = call;
  const prepared = prepareRequest(call, env);
  const canRepeat = clientMayRepeat(request);
  const deadline = startedAt + callTimeoutMs(definition, request.timeoutMs);
  const remainingMs = () => deadline - performance.now();

  for (let attempts = 1; ; attempts += 1) {
    const requestId = randomUUID();
    const signed = signRequest(prepared, requestId);
    const result =
      override === undefined
        ? await sendOnce(call, signed, remainingMs())
        : await sendToOverride(call, signed, override);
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

    if (override === undefined) {
      await waitFor(waitMs, signal);
    }
  }
}

export function callService<R extends z.ZodType | null>(
  call: ServiceCall<R>,
): Promise<ServiceResponse<R>> {
  return runServiceCall(call, sendWithRetries);
}
