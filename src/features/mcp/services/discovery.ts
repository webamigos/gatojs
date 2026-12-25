const DOCUMENT_PATHS: ReadonlySet<string> = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/api/mcp",
  "/.well-known/oauth-authorization-server/api/auth",
]);

const READABLE_BY_ANY_SITE = { "Access-Control-Allow-Origin": "*" };

function hasDocument(request: Request): boolean {
  return DOCUMENT_PATHS.has(new URL(request.url).pathname);
}

export function noDiscoveryDocument(): Response {
  return new Response(null, {
    status: 404,
    headers: { ...READABLE_BY_ANY_SITE, "Cache-Control": "no-store" },
  });
}

export async function discoveryDocument(request: Request): Promise<Response> {
  if (!hasDocument(request)) {
    return noDiscoveryDocument();
  }
  const { auth } = await import("@/shared/lib/auth");
  const { body, status, headers } = await auth.handler(request);
  const readable = new Headers(headers);
  readable.set("Access-Control-Allow-Origin", "*");
  return new Response(body, { status, headers: readable });
}

export function discoveryPreflight(request: Request): Response {
  if (!hasDocument(request)) {
    return noDiscoveryDocument();
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...READABLE_BY_ANY_SITE,
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}
