import { DomainError } from "@/shared/utils/error-handling";
import type { OrgContext } from "./org-context";

export type ServiceModeConfirmation = {
  serviceModeConfirmed: true;
  organizationId: string;
};

const SERVICE_MODE_CONFIRMATION_CODE =
  "core.service-mode-confirmation-required";

export class ServiceModeConfirmationError extends DomainError {
  constructor() {
    super(SERVICE_MODE_CONFIRMATION_CODE, {
      code: SERVICE_MODE_CONFIRMATION_CODE,
    });
    this.name = "ServiceModeConfirmationError";
  }
}

function confirmsOrganization(
  confirmation: unknown,
  organizationId: string,
): boolean {
  if (typeof confirmation !== "object" || confirmation === null) {
    return false;
  }
  const candidate = confirmation as Record<string, unknown>;
  return (
    candidate.serviceModeConfirmed === true &&
    candidate.organizationId === organizationId
  );
}

export function assertServiceModeConfirmed(
  context: OrgContext,
  confirmation: unknown,
): void {
  if (confirmation === undefined && !context.serviceMode) {
    return;
  }
  if (!confirmsOrganization(confirmation, context.organizationId)) {
    throw new ServiceModeConfirmationError();
  }
}
