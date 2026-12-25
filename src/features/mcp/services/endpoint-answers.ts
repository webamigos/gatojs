export const NO_STORE = { "Cache-Control": "no-store" };

const ALLOWED_METHODS = { Allow: "POST, OPTIONS" };

type ErrorCode =
  | "forbidden"
  | "insufficient_scope"
  | "internal"
  | "invalid_request"
  | "rate_limited"
  | "timeout"
  | "too_large"
  | "unauthorized";

export function errorAnswer(
  status: number,
  error: ErrorCode,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error },
    { status, headers: { ...NO_STORE, ...headers } },
  );
}

export function endpointDisabled(): Response {
  return new Response(null, { status: 404, headers: NO_STORE });
}

export function methodNotAllowed(): Response {
  return new Response(null, {
    status: 405,
    headers: { ...NO_STORE, ...ALLOWED_METHODS },
  });
}

export function preflightAnswer(headers: Record<string, string>): Response {
  return new Response(null, {
    status: 204,
    headers: { ...NO_STORE, ...ALLOWED_METHODS, ...headers },
  });
}

export function rateLimited(
  retryAfterSeconds: number,
  headers: Record<string, string> = {},
): Response {
  return errorAnswer(429, "rate_limited", {
    ...headers,
    "Retry-After": String(retryAfterSeconds),
  });
}
