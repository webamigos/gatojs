import type { ExternalServiceEnv } from "@gatojs/env";
import type { z } from "zod";
import type { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";
import type {
  OutboundAnswer,
  OutboundRequest,
} from "@/shared/lib/outbound/transport";
import type { ServiceContext } from "./caller-context";
import type { ServiceRequest } from "./service-request";

export interface OverriddenCall {
  context: ServiceContext;
  request: ServiceRequest<z.ZodType | null>;
}

export interface TransportOverride {
  env: ExternalServiceEnv;
  // WHY: a returned SafeFetchError is a failure of the network; a thrown error is a mistake in the test and is never mapped.
  send(
    signed: OutboundRequest,
    call: OverriddenCall,
  ): OutboundAnswer | SafeFetchError;
}

const overrides = new Map<string, TransportOverride>();

export function transportOverrideFor(
  service: string,
): TransportOverride | undefined {
  return overrides.get(service);
}

export function setTransportOverride(
  service: string,
  override: TransportOverride,
): void {
  overrides.set(service, override);
}

export function removeTransportOverride(
  service: string,
  override: TransportOverride,
): void {
  if (overrides.get(service) === override) {
    overrides.delete(service);
  }
}
