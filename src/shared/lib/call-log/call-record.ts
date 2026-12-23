export const CALL_OUTCOMES = [
  "ok",
  "failed",
  "denied",
  "invalid_input",
  "mutation_denied",
  "rate_limited",
  "error",
] as const;

export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_REASONS = ["revoked", "expired", "scope"] as const;

export type CallReason = (typeof CALL_REASONS)[number];

export interface CallRecord {
  organizationId: string;
  credentialType: string;
  credentialId: string;
  userId: string | null;
  operation: string;
  method: string | null;
  status: number | null;
  outcome: CallOutcome;
  reason: CallReason | null;
  durationMs: number | null;
  correlationId: string;
  refusal: boolean;
}

export interface CallRow extends Omit<CallRecord, "refusal"> {
  id: string;
  count: number;
  createdAt: Date;
}
