import { z } from "zod";
import {
  SafeFetchError,
  type SafeFetchErrorCode,
} from "@/shared/lib/outbound/safe-fetch-error";
import { parseJson } from "./response-body";
import { ServiceCallError, type ExternalErrorCode } from "./service-call-error";

const RETRYABLE: Readonly<Record<ExternalErrorCode, boolean>> = {
  "core.external-unavailable": true,
  "core.external-timeout": true,
  "core.external-busy": true,
  "core.external-not-found": false,
  "core.external-conflict": false,
  "core.external-rejected": false,
  "core.external-bad-response": false,
};

const CODE_BY_STATUS: ReadonlyMap<number, ExternalErrorCode> = new Map([
  [404, "core.external-not-found"],
  [409, "core.external-conflict"],
  [429, "core.external-busy"],
  [504, "core.external-timeout"],
]);

const CODE_BY_PROBLEM: Readonly<Record<SafeFetchErrorCode, ExternalErrorCode>> =
  {
    dns: "core.external-unavailable",
    connect: "core.external-unavailable",
    tls: "core.external-unavailable",
    "blocked-address": "core.external-unavailable",
    timeout: "core.external-timeout",
    "response-too-large": "core.external-bad-response",
  };

const ERROR_BODY = z.object({ error: z.object({ code: z.string() }) });

export function isRefusedIdentity(status: number | null): boolean {
  return status === 401 || status === 403;
}

function codeForStatus(status: number): ExternalErrorCode {
  const exact = CODE_BY_STATUS.get(status);
  if (exact !== undefined) {
    return exact;
  }

  if (status >= 500) {
    return "core.external-unavailable";
  }

  return status >= 400
    ? "core.external-rejected"
    : "core.external-bad-response";
}

function errorCodeIn(body: Buffer): string | undefined {
  const json = parseJson(body);
  return json.ok
    ? ERROR_BODY.safeParse(json.value).data?.error.code
    : undefined;
}

function knownCode(
  status: number,
  body: Buffer,
  known: Readonly<Record<string, string>>,
): string | undefined {
  // WHY: 401 and 403 mean a wrong key or clock, never a mistake of the user that a module could explain.
  if (isRefusedIdentity(status)) {
    return undefined;
  }

  const code = errorCodeIn(body);
  return code !== undefined && Object.hasOwn(known, code)
    ? known[code]
    : undefined;
}

export function transportProblem(
  error: unknown,
): SafeFetchErrorCode | undefined {
  return error instanceof SafeFetchError ? error.code : undefined;
}

export function errorForStatus(
  service: string,
  status: number,
  body: Buffer,
  known: Readonly<Record<string, string>>,
): ServiceCallError {
  const code = codeForStatus(status);

  return new ServiceCallError({
    service,
    code: knownCode(status, body, known) ?? code,
    retryable: RETRYABLE[code],
    status,
  });
}

export function errorForTransport(
  service: string,
  error: unknown,
): ServiceCallError {
  const problem = transportProblem(error);
  const code =
    problem === undefined
      ? "core.external-unavailable"
      : CODE_BY_PROBLEM[problem];

  return new ServiceCallError({ service, code, retryable: RETRYABLE[code] });
}

export function errorForUnexpectedBody(
  service: string,
  status: number,
): ServiceCallError {
  return new ServiceCallError({
    service,
    code: "core.external-bad-response",
    retryable: false,
    status,
  });
}

// WHY: the service may have done the work, so a job must not send a write without a key again.
export function withoutRetry(error: ServiceCallError): ServiceCallError {
  return new ServiceCallError({
    service: error.service,
    code: error.code,
    retryable: false,
    status: error.status ?? undefined,
  });
}

export function errorForMissingConfiguration(
  service: string,
): ServiceCallError {
  return new ServiceCallError({
    service,
    code: "core.external-unavailable",
    retryable: false,
  });
}
