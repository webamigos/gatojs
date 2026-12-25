import { defineRequestState } from "@better-auth/core/context";

export interface ConsentApproval {
  userId: string;
  clientId: string;
  organizationId: string;
  scopes: string[];
}

export const consentApproval = defineRequestState<ConsentApproval | null>(
  () => null,
);
