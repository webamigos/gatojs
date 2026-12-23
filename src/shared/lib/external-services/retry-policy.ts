import type { z } from "zod";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import { parseRetryAfter, retryDelayMs } from "@/shared/lib/outbound/retry";
import type { ServiceCallProblem } from "./observe";
import type { ServiceRequest } from "./service-request";

const RETRY_SCHEDULE_MS: readonly number[] = [200, 1_000];
const REPEATED_STATUSES: readonly number[] = [429, 502, 503, 504];
const REPEATED_PROBLEMS: readonly ServiceCallProblem[] = ["connect", "timeout"];

export interface FailedAttempt {
  status: number | null;
  problem?: ServiceCallProblem;
  retryAfter?: string;
}

function isWorthRepeating({ status, problem }: FailedAttempt): boolean {
  return (
    (status !== null && REPEATED_STATUSES.includes(status)) ||
    (problem !== undefined && REPEATED_PROBLEMS.includes(problem))
  );
}

export function isRepeatable(
  request: ServiceRequest<z.ZodType | null>,
): boolean {
  return request.method === "GET" || typeof request.idempotencyKey === "string";
}

export function clientMayRepeat(
  request: ServiceRequest<z.ZodType | null>,
): boolean {
  // WHY: a job has its own attempts; a second layer would multiply the load on a failing service.
  return isRepeatable(request) && !isInJobScope();
}

export function waitBeforeRetryMs(input: {
  attempt: number;
  failure: FailedAttempt;
  remainingMs: number;
}): number | null {
  const { attempt, failure, remainingMs } = input;
  if (!isWorthRepeating(failure)) {
    return null;
  }

  const waitMs = retryDelayMs({
    attempt,
    schedule: RETRY_SCHEDULE_MS,
    retryAfterSeconds: parseRetryAfter(failure.retryAfter, new Date()),
  });

  return waitMs !== null && waitMs < remainingMs ? waitMs : null;
}
