import { currentRequestPrincipal } from "@/shared/lib/auth/request-principal";

export function callCorrelationId(): string | undefined {
  return currentRequestPrincipal()?.correlationId;
}
