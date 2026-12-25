import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthEndpoint, type createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { deletedApps, emitted, prisma } = vi.hoisted(() => {
  const deleted: unknown[] = [];
  const oauthClient = {
    findUnique: async () => ({ name: "Claude" }),
    deleteMany: async ({ where }: { where: { id: { in: unknown[] } } }) => {
      deleted.push(...where.id.in);
    },
  };
  return {
    deletedApps: deleted,
    emitted: [] as unknown[],
    prisma: {
      oauthClient,
      oauthRefreshToken: { findUnique: async () => null },
      $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
        work({ oauthClient, $queryRaw: async () => [{ id: "unused-app" }] }),
    },
  };
});

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma }));
vi.mock("@/shared/lib/events/emit-event", () => ({
  emitEvent: async (...event: unknown[]) => {
    emitted.push(event);
  },
}));

import { consentApproval } from "../services/consent-approval";
import { gatoMcpGuardPlugin } from "../services/guard-plugin";

const ORIGIN = "http://localhost:3000";
const RESOURCE = "http://localhost:3000/api/mcp";
const ORGANIZATION_ID = "0190a000-0000-7000-8000-0000000000b1";
const REFRESH_BODY = { grant_type: "refresh_token", refresh_token: "ended" };

const CLOSED_PATHS = [
  "/token",
  "/oauth2/client/rotate-keys",
  "/oauth2/client/rotate-secret",
  "/oauth2/create-client",
  "/oauth2/delete-client",
  "/oauth2/delete-consent",
  "/oauth2/end-session",
  "/oauth2/end-session/confirm",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/get-consent",
  "/oauth2/get-consents",
  "/oauth2/public-client",
  "/oauth2/public-client-prelogin",
  "/oauth2/update-client",
  "/oauth2/update-consent",
  "/oauth2/userinfo",
];
const OPEN_PATHS = [
  "/oauth2/authorize",
  "/oauth2/consent",
  "/oauth2/continue",
  "/oauth2/introspect",
  "/oauth2/register",
  "/oauth2/revoke",
  "/oauth2/token",
];
const PATHS_OF_A_PERSON = [
  "/oauth2/authorize",
  "/oauth2/continue",
  "/oauth2/consent",
];

type Row = Record<string, unknown>;
type Context = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];
type Answer = (ctx: Context) => unknown;

const answers = new Map<string, Answer>();

const libraryEndpoints = {
  id: "library-endpoints",
  endpoints: Object.fromEntries(
    [...CLOSED_PATHS, ...OPEN_PATHS].map((path) => [
      path,
      createAuthEndpoint(path, { method: ["GET", "POST"] }, async (ctx) => {
        const answer = answers.get(path);
        return answer === undefined
          ? ctx.json({ query: ctx.query, body: ctx.body })
          : answer(ctx as unknown as Context);
      }),
    ]),
  ),
};

let db: Record<string, Row[]>;
let auth: ReturnType<typeof createAuth>;
let cookie: string;

function createAuth() {
  return betterAuth({
    database: memoryAdapter(db),
    secret: "guard-plugin-secret-".padEnd(48, "x"),
    baseURL: ORIGIN,
    logger: { disabled: true },
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true },
    session: { cookieCache: { enabled: true, maxAge: 300 } },
    plugins: [
      admin(),
      libraryEndpoints as BetterAuthPlugin,
      gatoMcpGuardPlugin(RESOURCE),
    ],
  });
}

function ask(path: string, init: { headers?: Row; body?: unknown } = {}) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: init.body === undefined ? "GET" : "POST",
      headers: {
        origin: ORIGIN,
        ...(init.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
}

function askSignedIn(path: string, body?: unknown) {
  return ask(path, { headers: { cookie }, body });
}

async function statusesOfAPerson(): Promise<number[]> {
  const statuses: number[] = [];
  for (const path of PATHS_OF_A_PERSON) {
    statuses.push((await askSignedIn(path, {})).status);
  }
  return statuses;
}

beforeEach(async () => {
  answers.clear();
  deletedApps.length = 0;
  emitted.length = 0;
  db = { user: [], session: [], account: [], verification: [] };
  auth = createAuth();
  const { headers } = await auth.api.signUpEmail({
    body: { name: "Anna", email: "anna@example.com", password: "Password-123" },
    returnHeaders: true,
  });
  cookie = headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
});

describe("the endpoints of the library", () => {
  it.each(CLOSED_PATHS)("%s does not exist over HTTP", async (path) => {
    for (const response of [
      await askSignedIn(path),
      await askSignedIn(path, {}),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
    }
  });

  it.each([
    "/oauth2/authorize",
    "/oauth2/continue",
    "/oauth2/introspect",
    "/oauth2/revoke",
    "/oauth2/token",
  ])("%s stays open", async (path) => {
    expect((await ask(path, { body: {} })).status).toBe(200);
  });

  it("stay usable for the code of the app on the server", async () => {
    const api = auth.api as unknown as Record<
      string,
      (input: unknown) => Promise<unknown>
    >;

    expect(await api["/oauth2/get-client"]?.({ body: { own: true } })).toEqual({
      body: { own: true },
    });
  });
});

describe("a request that names no resource", () => {
  it.each(["/oauth2/authorize", "/oauth2/token"])(
    "means the one of this app at %s",
    async (path) => {
      expect(await (await ask(`${path}?state=1`)).json()).toEqual({
        query: { state: "1", resource: "http://localhost:3000/api/mcp" },
        body: { resource: "http://localhost:3000/api/mcp" },
      });
    },
  );

  it("is left as it is at another endpoint", async () => {
    expect(
      await (await ask("/oauth2/revoke", { body: { token: "t" } })).json(),
    ).toEqual({ query: {}, body: { token: "t" } });
  });
});

describe("the registration of an app", () => {
  const APP = { redirect_uris: ["https://client.example/cb"] };

  it("is refused before the library sees a bad one", async () => {
    const response = await ask("/oauth2/register", {
      body: { redirect_uris: ["http://client.example/cb"] },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "invalid_redirect_uri",
    });
    expect(deletedApps).toEqual([]);
  });

  it("deletes the apps nobody uses once it succeeded", async () => {
    answers.set("/oauth2/register", (ctx) => ctx.json({ client_id: "app-1" }));

    const response = await ask("/oauth2/register", { body: APP });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ client_id: "app-1" });
    expect(deletedApps).toEqual(["unused-app"]);
  });

  it.each([
    ["an object without a client", { error: "server_error" }],
    ["a text that names one", "client_id"],
    ["null", null],
    ["nothing", undefined],
  ])("deletes nothing when the library answers %s", async (_label, answer) => {
    answers.set("/oauth2/register", () => answer);

    const response = await ask("/oauth2/register", { body: APP });

    expect(response.status).toBe(200);
    expect(deletedApps).toEqual([]);
  });

  it("deletes nothing when the library fails", async () => {
    answers.set("/oauth2/register", (ctx) => {
      throw ctx.error("BAD_REQUEST", { error: "invalid_scope" });
    });

    const response = await ask("/oauth2/register", { body: APP });

    expect(response.status).toBe(400);
    expect(deletedApps).toEqual([]);
  });

  it("is the only step that deletes apps", async () => {
    answers.set("/oauth2/token", (ctx) => ctx.json({ client_id: "app-1" }));

    expect((await ask("/oauth2/token", { body: {} })).status).toBe(200);
    expect(deletedApps).toEqual([]);
  });
});

describe("a refresh token that is not stored", () => {
  it("is refused at the token endpoint", async () => {
    const response = await ask("/oauth2/token", { body: REFRESH_BODY });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "invalid_grant",
      error_description: "invalid refresh token",
    });
  });

  it("may still be revoked", async () => {
    expect((await ask("/oauth2/revoke", { body: REFRESH_BODY })).status).toBe(
      200,
    );
  });
});

describe("the person who connects an app", () => {
  it("has to be signed in to answer the consent, not to start or go on", async () => {
    expect((await ask("/oauth2/consent", { body: {} })).status).toBe(401);
    expect((await ask("/oauth2/authorize")).status).toBe(200);
    expect((await ask("/oauth2/continue", { body: {} })).status).toBe(200);
  });

  it("goes through every step with a session", async () => {
    expect(await statusesOfAPerson()).toEqual([200, 200, 200]);
  });

  it("is stopped at every step while another user acts as them", async () => {
    cookie = cookie.split("; ")[0] ?? "";
    for (const session of db.session ?? []) {
      session.impersonatedBy = "admin-1";
    }

    expect(await statusesOfAPerson()).toEqual([403, 403, 403]);
    expect(await (await askSignedIn("/oauth2/authorize")).json()).toEqual({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
  });

  it("is stopped at every step when suspended, also with a cached session", async () => {
    for (const user of db.user ?? []) {
      user.banned = true;
    }

    expect(await statusesOfAPerson()).toEqual([403, 403, 403]);
    expect(await (await askSignedIn("/oauth2/authorize")).json()).toEqual({
      code: "BANNED_USER",
      message: "This account is suspended. Contact the administrator.",
    });
  });

  it("is stopped at every step when the account is gone", async () => {
    db.user?.splice(0);

    expect(await statusesOfAPerson()).toEqual([401, 401, 401]);
  });

  it("may only start with a session that ended and is still cached", async () => {
    db.session?.splice(0);

    expect(await statusesOfAPerson()).toEqual([200, 401, 401]);
  });

  it("cannot allow an app without a request of that app", async () => {
    const response = await askSignedIn("/oauth2/consent", {
      accept: true,
      organization_id: ORGANIZATION_ID,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      code: "MCP_CONNECT_REFUSED",
      message: "You cannot connect AI apps in this organization",
    });
  });
});

describe("a stored consent", () => {
  async function connected(ctx: Context) {
    await consentApproval.set({
      userId: "user-1",
      clientId: "app-1",
      organizationId: ORGANIZATION_ID,
      scopes: ["mcp:read"],
    });
    return ctx.json({ url: "https://client.example/cb?code=1" });
  }

  it("is announced as a connection", async () => {
    answers.set("/oauth2/consent", connected);

    await askSignedIn("/oauth2/consent", { accept: false });

    expect(emitted).toEqual([
      [
        { organizationId: ORGANIZATION_ID, actorUserId: "user-1" },
        "mcp.connected",
        {
          userId: "user-1",
          clientId: "app-1",
          clientName: "Claude",
          scopes: ["mcp:read"],
        },
      ],
    ]);
  });

  it("is not announced when nobody approved it here", async () => {
    answers.set("/oauth2/consent", (ctx) =>
      ctx.json({ url: "https://client.example/cb?code=1" }),
    );

    const response = await askSignedIn("/oauth2/consent", { accept: false });

    expect(response.status).toBe(200);
    expect(emitted).toEqual([]);
  });

  it("is announced by no other step", async () => {
    answers.set("/oauth2/continue", connected);

    await askSignedIn("/oauth2/continue", {});

    expect(emitted).toEqual([]);
  });
});

describe("an answer of the library that authorize refuses", () => {
  it("sends a browser to the error page of the app", async () => {
    answers.set("/oauth2/authorize", (ctx) => {
      throw ctx.redirect("/sign-in?error=invalid_client");
    });

    const response = await ask("/oauth2/authorize?client_id=app-1");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/oauth/error");
  });

  it("names the error page for a fetch", async () => {
    answers.set("/oauth2/authorize", (ctx) =>
      ctx.json({ redirect: true, url: "/sign-in?error=invalid_client" }),
    );

    const response = await ask("/oauth2/authorize?client_id=app-1");

    expect(await response.json()).toEqual({
      redirect: true,
      url: "/oauth/error",
    });
  });

  it("stays as it is at another endpoint", async () => {
    answers.set("/oauth2/continue", (ctx) => {
      throw ctx.redirect("/sign-in?error=invalid_client");
    });

    const response = await ask("/oauth2/continue", { body: {} });

    expect(response.headers.get("location")).toBe(
      "/sign-in?error=invalid_client",
    );
  });
});
