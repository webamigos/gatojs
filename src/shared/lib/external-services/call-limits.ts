import type { OutboundLimits } from "@/shared/lib/outbound/transport";
import { ServiceRequestError } from "./request-target";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;
const CONNECT_TIMEOUT_MS = 5_000;
// WHY: Node runs a timer with a longer delay after 1 ms.
const MAX_LIMIT = 2_147_483_647;

export interface ServiceLimits {
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  maxResponseBytes?: number;
}

function assertLimit(
  name: keyof ServiceLimits,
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
  assertLimit("maxResponseBytes", limits.maxResponseBytes);
}

export function callTimeoutMs(
  service: ServiceLimits,
  requestedMs: number | undefined,
): number {
  assertLimit("timeoutMs", requestedMs);

  const serviceLimit = service.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return Math.min(serviceLimit, requestedMs ?? serviceLimit);
}

export function attemptLimits(
  service: ServiceLimits,
  remainingMs: number,
): OutboundLimits {
  return {
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    totalTimeoutMs: Math.min(
      service.attemptTimeoutMs ?? remainingMs,
      remainingMs,
    ),
    maxResponseBytes: service.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
  };
}
