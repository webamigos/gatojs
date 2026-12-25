import { vi } from "vitest";
import type { Visitor } from "./consent-world-fixture";

const COOKIE_SEPARATOR = "; ";

export interface ModuleSwitch {
  modules: { mcp: { enabled: boolean } };
}

function load() {
  return Promise.all([
    import("./consent-world-fixture"),
    import("./connected-app-fixture"),
    import("./oauth-flow-fixture"),
    import("./mcp-route-fixture"),
    import("./mcp-client-fixture"),
    import("./server-request-fixture"),
    import("@/test/integration/two-factor-user"),
  ]);
}

export interface RunningApp {
  world: Awaited<ReturnType<typeof load>>[0];
  connections: Awaited<ReturnType<typeof load>>[1];
  oauth: Awaited<ReturnType<typeof load>>[2];
  endpoint: Awaited<ReturnType<typeof load>>[3];
  client: Awaited<ReturnType<typeof load>>[4];
  request: Awaited<ReturnType<typeof load>>[5];
  factors: Awaited<ReturnType<typeof load>>[6];
}

// WHY: a project turns a module on or off in its config and starts again. New copies of every file
// read the changed config, while the database keeps what the app before them wrote.
export async function startApp(
  config: ModuleSwitch,
  enabled: boolean,
): Promise<RunningApp> {
  config.modules.mcp.enabled = enabled;
  vi.resetModules();
  const [world, connections, oauth, endpoint, client, request, factors] =
    await load();
  return { world, connections, oauth, endpoint, client, request, factors };
}

export async function signIn(
  { world }: RunningApp,
  email: string,
  password: string,
): Promise<Visitor> {
  const visitor = world.visitorWithoutSession();
  const response = await visitor.browser.post("/sign-in/email", {
    email,
    password,
  });
  if ((await visitor.browser.signedInEmail()) !== email) {
    throw new Error(`the sign-in of ${email} answered ${response.status}`);
  }
  return visitor;
}

export async function withSameCookies(
  { world }: RunningApp,
  visitor: Visitor,
): Promise<Visitor> {
  const cookies = (await visitor.requestHeaders()).get("cookie") ?? "";
  const moved = world.visitorWithoutSession();
  for (const cookie of cookies.split(COOKIE_SEPARATOR)) {
    const separator = cookie.indexOf("=");
    moved.browser.setCookie(
      cookie.slice(0, separator),
      cookie.slice(separator + 1),
    );
  }
  return moved;
}

export async function connectedClientIds(
  { connections, request }: RunningApp,
  visitor: Visitor,
  organizationId: string,
): Promise<string[]> {
  await connections.actIn(visitor, organizationId);
  request.serverRequest.headers = await visitor.requestHeaders();
  const { getMyConnections } =
    await import("@/features/mcp/services/queries/my-connections-query");
  return (await getMyConnections()).map(({ clientId }) => clientId);
}
