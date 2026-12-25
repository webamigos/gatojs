import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { DomainError } from "@/shared/utils/error-handling";
import { JobPayloadMismatchError } from "./envelope";
import { JobFailure } from "./runtime";

export function isFinalJobError(error: unknown): boolean {
  return (
    ((error instanceof JobFailure || error instanceof ServiceCallError) &&
      !error.retryable) ||
    error instanceof ServiceRequestError ||
    error instanceof DomainError ||
    error instanceof JobPayloadMismatchError
  );
}
