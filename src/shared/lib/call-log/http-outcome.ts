import type { CallOutcome } from "./call-record";

const CLIENT_ERROR_OUTCOMES: Partial<Record<number, CallOutcome>> = {
  400: "invalid_input",
  401: "denied",
  403: "denied",
  422: "invalid_input",
};

export function outcomeOfStatus(status: number): CallOutcome {
  if (status < 400) {
    return "ok";
  }
  if (status >= 500) {
    return "error";
  }
  return CLIENT_ERROR_OUTCOMES[status] ?? "failed";
}
