export type SafeFetchErrorCode =
  | "blocked-address"
  | "dns"
  | "connect"
  | "timeout"
  | "tls"
  | "response-too-large";

export class SafeFetchError extends Error {
  name = "SafeFetchError";
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, cause?: unknown) {
    super(code);
    this.code = code;
    this.cause = cause;
  }
}
