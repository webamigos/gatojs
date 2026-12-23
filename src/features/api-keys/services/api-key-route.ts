import { after } from "next/server";
import { callLogSettled, recordCall } from "@/shared/lib/call-log";
import {
  CALL_REASONS,
  type CallRecord,
} from "@/shared/lib/call-log/call-record";
import { correlationIdOf } from "@/shared/lib/call-log/correlation-id";
import { outcomeOfStatus } from "@/shared/lib/call-log/http-outcome";
import { logger } from "@/shared/lib/logger";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import type { RateLimitPolicy } from "./api-limits";
import type {
  ApiKeyAuthResult,
  ApiKeyCheck,
  ApiKeyContext,
} from "./authenticate-api-key";
import { rateLimitHeaders } from "./rate-limit-headers";

const API_KEYS_MODULE = "api-keys";
const RESERVED_POLICY_NAME = "default";
const POLICY_NAME = /^[a-z0-9-]+$/;
const OPERATION = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const NO_STORE = { "Cache-Control": "no-store" };

export interface ApiKeyRouteOptions {
  module: string;
  scope: string;
  operation: string;
  limits?: readonly RateLimitPolicy[];
}

export interface ApiKeyRouteInput<P> {
  request: Request;
  context: ApiKeyContext;
  params: P;
  correlationId: string;
}

type ApiKeyRouteHandler<P> = (
  input: ApiKeyRouteInput<P>,
) => Response | Promise<Response>;

type CallDetails = Pick<CallRecord, "operation" | "method" | "correlationId">;
type CallCredential = NonNullable<ApiKeyCheck["credential"]>;
type CallResult = Pick<
  CallRecord,
  "status" | "outcome" | "reason" | "durationMs" | "refusal"
>;
type RefusedResult = Extract<ApiKeyAuthResult, { ok: false }>;

function assertOperation(operation: string): void {
  if (!OPERATION.test(operation)) {
    throw new Error(
      `apiKeyRoute: operation "${operation}" must look like "deliveries.list"`,
    );
  }
}

function assertPolicies(limits: readonly RateLimitPolicy[]): void {
  const names = new Set<string>();
  for (const { name, max } of limits) {
    if (!POLICY_NAME.test(name) || name === RESERVED_POLICY_NAME) {
      throw new Error(
        `apiKeyRoute: policy "${name}" must use lowercase letters, digits and "-", and "default" is reserved`,
      );
    }
    if (names.has(name)) {
      throw new Error(`apiKeyRoute: policy "${name}" is listed twice`);
    }
    if (!Number.isInteger(max) || max < 1) {
      throw new Error(
        `apiKeyRoute: policy "${name}" needs a whole number above 0 as max`,
      );
    }
    names.add(name);
  }
}

function waitForCallLogAfterResponse(): void {
  try {
    after(() => callLogSettled());
  } catch {
    // WHY: after() throws outside a request of Next.js. The buffer writes the row anyway, so
    // the caller still gets the answer.
  }
}

function record(
  call: CallDetails,
  { apiKeyId, organizationId }: CallCredential,
  result: CallResult,
): void {
  recordCall({
    ...call,
    ...result,
    organizationId,
    credentialType: "api_key",
    credentialId: apiKeyId,
    userId: null,
  });
  waitForCallLogAfterResponse();
}

function recordRefusal(
  call: CallDetails,
  credential: CallCredential,
  { status, error }: RefusedResult,
): void {
  record(call, credential, {
    status,
    outcome: error === "rate_limited" ? "rate_limited" : "denied",
    reason: CALL_REASONS.find((reason) => reason === error) ?? null,
    durationMs: null,
    refusal: true,
  });
}

function refusalHeaders(
  status: RefusedResult["status"],
  { quotas, retryAfterSeconds }: ApiKeyCheck,
): Record<string, string> {
  return {
    ...(status === 401 ? {} : rateLimitHeaders(quotas)),
    ...(retryAfterSeconds === null
      ? {}
      : { "Retry-After": String(retryAfterSeconds) }),
  };
}

function internalError(headers: Record<string, string>): Response {
  return Response.json({ error: "internal" }, { status: 500, headers });
}

// WHY: the headers of some responses, such as Response.redirect(), are read-only.
function withHeaders(
  response: Response,
  added: Record<string, string>,
): Response {
  const headers = new Headers(response.headers);
  Object.entries(added).forEach(([name, value]) => headers.set(name, value));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function apiKeyRoute<P = Record<string, never>>(
  { module, scope, operation, limits = [] }: ApiKeyRouteOptions,
  handler: ApiKeyRouteHandler<P>,
): (request: Request, route?: { params: Promise<P> }) => Promise<Response> {
  assertOperation(operation);
  assertPolicies(limits);

  async function checkKey(
    request: Request,
    correlationId: string,
  ): Promise<ApiKeyCheck | null> {
    try {
      // WHY: the key check imports the auth setup, which reads the environment at once, and
      // next build imports route files without one.
      const { checkApiKey } = await import("./authenticate-api-key");
      return await checkApiKey(request, scope, { module, limits });
    } catch (error) {
      logger.error("[API] Key check failed", {
        operation,
        correlationId,
        error,
      });
      return null;
    }
  }

  async function answerOfHandler(
    { request, context, correlationId }: Omit<ApiKeyRouteInput<P>, "params">,
    sentParams: Promise<P> | undefined,
    headers: Record<string, string>,
  ): Promise<Response> {
    try {
      const params = (await sentParams) ?? ({} as P);
      const response = await runInRequestOrganization(context, async () =>
        handler({ request, context, params, correlationId }),
      );
      return withHeaders(response, headers);
    } catch (error) {
      logger.error("[API] Handler failed", {
        operation,
        apiKeyId: context.apiKeyId,
        organizationId: context.organizationId,
        correlationId,
        error,
      });
      return internalError(headers);
    }
  }

  return async (request, route) => {
    if (!isModuleEnabled(API_KEYS_MODULE) || !isModuleEnabled(module)) {
      return new Response(null, { status: 404, headers: NO_STORE });
    }
    const correlationId = correlationIdOf(request.headers);
    const call = { operation, method: request.method, correlationId };
    const ownHeaders = { ...NO_STORE, "x-correlation-id": correlationId };

    const check = await checkKey(request, correlationId);
    if (check === null) {
      return internalError(ownHeaders);
    }
    const { result, credential, quotas } = check;
    if (!result.ok) {
      if (credential !== null) {
        recordRefusal(call, credential, result);
      }
      return Response.json(
        { error: result.error },
        {
          status: result.status,
          headers: { ...ownHeaders, ...refusalHeaders(result.status, check) },
        },
      );
    }

    const { context } = result;
    const startedAt = performance.now();
    const response = await answerOfHandler(
      { request, context, correlationId },
      route?.params,
      { ...ownHeaders, ...rateLimitHeaders(quotas) },
    );
    record(call, context, {
      status: response.status,
      outcome: outcomeOfStatus(response.status),
      reason: null,
      durationMs: Math.round(performance.now() - startedAt),
      refusal: false,
    });
    return response;
  };
}
