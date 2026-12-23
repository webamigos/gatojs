export type ExternalErrorCode =
  | "core.external-unavailable"
  | "core.external-timeout"
  | "core.external-busy"
  | "core.external-not-found"
  | "core.external-conflict"
  | "core.external-rejected"
  | "core.external-bad-response";

export class ServiceCallError extends Error {
  name = "ServiceCallError";
  readonly service: string;
  readonly code: string;
  readonly retryable: boolean;
  readonly status: number | null;

  constructor(input: {
    service: string;
    code: string;
    retryable: boolean;
    status?: number;
  }) {
    super(`${input.service}: ${input.code}`);
    this.service = input.service;
    this.code = input.code;
    this.retryable = input.retryable;
    this.status = input.status ?? null;
  }
}
