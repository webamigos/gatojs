import type { ExternalServiceEnv } from "@gatojs/env";
import { activeTraceContext } from "@gatojs/observability";
import type { z } from "zod";
import type {
  OutboundMethod,
  OutboundRequest,
} from "@/shared/lib/outbound/transport";
import { encodeContext, type ServiceContext } from "./caller-context";
import { requestTarget, ServiceRequestError } from "./request-target";
import type { ServiceRequest } from "./service-request";
import { signedHeaders } from "./signed-request";

interface RequestInput {
  context: ServiceContext;
  request: ServiceRequest<z.ZodType | null>;
  signal: AbortSignal | undefined;
}

interface PreparedRequest {
  url: URL;
  method: OutboundMethod;
  body: string | undefined;
  signal: AbortSignal | undefined;
  context: string;
  idempotencyKey: string | null;
  secrets: readonly string[];
  fixedHeaders: Record<string, string>;
}

function stringified(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch {
    // WHY: the TypeError names the properties of the body, so it must not leave this function.
    return undefined;
  }
}

function jsonText(body: unknown): string {
  const text = stringified(body);
  if (text === undefined) {
    throw new ServiceRequestError("the body cannot be sent as JSON");
  }

  return text;
}

function signingSecrets({
  secret,
  previousSecret,
}: ExternalServiceEnv): string[] {
  return previousSecret === undefined ? [secret] : [secret, previousSecret];
}

function unsignedHeaders(body: string | undefined): Record<string, string> {
  const trace = activeTraceContext();

  return {
    accept: "application/json",
    ...(body === undefined ? {} : { "content-type": "application/json" }),
    ...(trace === null ? {} : { traceparent: trace.traceparent }),
  };
}

export function prepareRequest(
  { context, request, signal }: RequestInput,
  env: ExternalServiceEnv,
): PreparedRequest {
  const body = request.body === undefined ? undefined : jsonText(request.body);

  return {
    url: requestTarget(env.url, request.path, request),
    method: request.method,
    body,
    signal,
    context: encodeContext(context),
    idempotencyKey: request.idempotencyKey ?? null,
    secrets: signingSecrets(env),
    fixedHeaders: unsignedHeaders(body),
  };
}

export function signRequest(
  prepared: PreparedRequest,
  id: string,
): OutboundRequest {
  const { url, method, body, signal, fixedHeaders } = prepared;
  const timestamp = Math.floor(Date.now() / 1000);

  return {
    url,
    method,
    body,
    signal,
    headers: {
      ...fixedHeaders,
      ...signedHeaders({ ...prepared, id, timestamp }),
    },
  };
}
