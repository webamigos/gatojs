type RouteHandler = (
  request: Request,
  context: { params: Promise<{ path?: string[] }> },
) => Response | Promise<Response>;

type DiscoveryRoute = Record<"GET" | "OPTIONS", RouteHandler>;

const protectedResource = (): Promise<DiscoveryRoute> =>
  import("@/app/.well-known/oauth-protected-resource/[[...path]]/route");
const authorizationServer = (): Promise<DiscoveryRoute> =>
  import("@/app/.well-known/oauth-authorization-server/[[...path]]/route");

async function askRoute(
  loadRoute: () => Promise<DiscoveryRoute>,
  address: string,
  rest: string[],
  init: { method?: "GET" | "OPTIONS"; headers?: Record<string, string> },
): Promise<Response> {
  const { method = "GET", headers } = init;
  const route = await loadRoute();
  return route[method](
    new Request(`http://10.0.0.7:3000${address}`, { method, headers }),
    { params: Promise.resolve(rest.length === 0 ? {} : { path: rest }) },
  );
}

export function askProtectedResource(
  rest: string[],
  init: Parameters<typeof askRoute>[3] = {},
): Promise<Response> {
  const address = ["/.well-known/oauth-protected-resource", ...rest].join("/");
  return askRoute(protectedResource, address, rest, init);
}

export function askAuthorizationServer(
  rest: string[],
  init: Parameters<typeof askRoute>[3] = {},
): Promise<Response> {
  const address = ["/.well-known/oauth-authorization-server", ...rest].join(
    "/",
  );
  return askRoute(authorizationServer, address, rest, init);
}
