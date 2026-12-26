import type { OutboundLimits } from "@/shared/lib/outbound/transport";
import { ServiceRequestError } from "./request-target";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_STREAM_TIMEOUT_MS = 1_800_000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;
const CONNECT_TIMEOUT_MS = 5_000;
// WHY: Node runs a timer with a longer delay after 1 ms.
const MAX_LIMIT = 2_147_483_647;

export interface ServiceLimits {
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  streamTimeoutMs?: number;
  maxResponseBytes?: number;
}

function assertLimit(
  name: keyof ServiceLimits | "idleTimeoutMs",
  value: number | undefined,
): void {
  if (value === undefined) {
    return;
  }

  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ServiceRequestError(
      `${name} must be a whole number from 1 to ${MAX_LIMIT}`,
    );
  }
}

export function assertServiceLimits(limits: ServiceLimits): void {
  assertLimit("timeoutMs", limits.timeoutMs);
  assertLimit("attemptTimeoutMs", limits.attemptTimeoutMs);
  assertLimit("streamTimeoutMs", limits.streamTimeoutMs);
  assertLimit("maxResponseBytes", limits.maxResponseBytes);
}

function loweredBy(
  requestedMs: number | undefined,
  serviceLimitMs: number,
): number {
  assertLimit("timeoutMs", requestedMs);

  return Math.min(serviceLimitMs, requestedMs ?? serviceLimitMs);
}

export function callTimeoutMs(
  service: ServiceLimits,
  requestedMs: number | undefined,
): number {
  return loweredBy(requestedMs, service.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}

export function streamTimeoutMs(
  service: ServiceLimits,
  requestedMs: number | undefined,
): number {
  return loweredBy(
    requestedMs,
    service.streamTimeoutMs ?? DEFAULT_STREAM_TIMEOUT_MS,
  );
}

export function idleTimeoutMs(requestedMs: number | undefined): number {
  assertLimit("idleTimeoutMs", requestedMs);

  return requestedMs ?? DEFAULT_IDLE_TIMEOUT_MS;
}

export function outboundLimits(
  service: ServiceLimits,
  totalTimeoutMs: number,
): OutboundLimits {
  return {
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    totalTimeoutMs,
    maxResponseBytes: service.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
  };
}

export function attemptLimits(
  service: ServiceLimits,
  remainingMs: number,
): OutboundLimits {
  return outboundLimits(
    service,
    Math.min(service.attemptTimeoutMs ?? remainingMs, remainingMs),
  );
}
