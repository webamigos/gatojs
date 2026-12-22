import "server-only";

import { env } from "@/env";
import { gatoConfig } from "@/server-registry.generated";
import {
  outboundPolicy,
  SafeFetchError,
  type safeFetch,
  type SafeFetchResult,
} from "@/shared/lib/outbound";
import { parseRetryAfter } from "@/shared/lib/outbound/retry";
import { signWebhook } from "@/shared/lib/signing";
import type { ClaimedAttempt } from "./claim-attempt";
import type { AttemptError } from "./delivery-error";
import { openSecrets } from "./endpoint-secret";
import { webhookBody } from "./message";

const USER_AGENT = "GatoJS-Webhooks/1";
const NUL = /\0/g;
const SIGNATURE = /v1,[A-Za-z0-9+/\\]+=*/g;
const REMOVED_SIGNATURE = "v1,[removed]";
const GONE = 410;

export interface AttemptResult {
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  statusCode: number | null;
  error: AttemptError | null;
  responseSnippet: string | null;
  isGone: boolean;
  retryAfterSeconds?: number;
}

type AttemptTimes = Pick<AttemptResult, "startedAt" | "finishedAt">;

// WHY: Postgres refuses NUL, and a receiver that echoes the request would put its signature
// into the log of the organization.
function storableSnippet(bodySnippet: string): string {
  return bodySnippet
    .replace(NUL, "")
    .toWellFormed()
    .replace(SIGNATURE, REMOVED_SIGNATURE);
}

function statusError(status: number): AttemptError | null {
  if (status >= 200 && status < 300) {
    return null;
  }
  return status >= 300 && status < 400 ? "redirect" : "http-status";
}

function answered(
  { status, headers, bodySnippet, durationMs }: SafeFetchResult,
  times: AttemptTimes,
): AttemptResult {
  return {
    ...times,
    durationMs,
    statusCode: status,
    error: statusError(status),
    responseSnippet: storableSnippet(bodySnippet),
    isGone: status === GONE,
    retryAfterSeconds: parseRetryAfter(
      headers["retry-after"],
      times.finishedAt,
    ),
  };
}

// WHY: the message and the cause of the error can hold a resolved address, so only its code is kept.
function unanswered(error: unknown, times: AttemptTimes): AttemptResult {
  return {
    ...times,
    durationMs: times.finishedAt.getTime() - times.startedAt.getTime(),
    statusCode: null,
    error: error instanceof SafeFetchError ? error.code : "connect",
    responseSnippet: null,
    isGone: false,
  };
}

async function signedRequest(
  { message, secrets }: ClaimedAttempt,
  now: Date,
  signal: AbortSignal,
) {
  const body = webhookBody(message);
  const timestamp = Math.floor(now.getTime() / 1000);
  const signature = signWebhook({
    secrets: await openSecrets(secrets, now),
    id: message.id,
    timestamp,
    body,
  });
  return {
    method: "POST" as const,
    headers: {
      "content-type": "application/json",
      "user-agent": USER_AGENT,
      "webhook-id": message.id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signature,
    },
    body,
    signal,
  };
}

export async function sendAttempt(
  claimed: ClaimedAttempt,
  signal: AbortSignal,
  io: { fetch: typeof safeFetch; now: () => Date },
): Promise<AttemptResult> {
  const startedAt = io.now();
  const request = await signedRequest(claimed, startedAt, signal);
  const policy = outboundPolicy(gatoConfig, env.TARGET_ENV);
  try {
    const answer = await io.fetch(claimed.url, request, policy);
    return answered(answer, { startedAt, finishedAt: io.now() });
  } catch (error) {
    return unanswered(error, { startedAt, finishedAt: io.now() });
  }
}
