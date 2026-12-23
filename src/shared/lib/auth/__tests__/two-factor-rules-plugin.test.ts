import type { GenericEndpointContext } from "better-auth";
import { serializeSignedCookie } from "better-call";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findFactor, stored, deleteSessions } = vi.hoisted(() => ({
  findFactor: vi.fn(),
  stored: {
    emailVerified: true,
    twoFactorEnabled: false,
    confirmedRows: 1,
    codeUnused: true,
  },
  deleteSessions: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => {
  const client = {
    $queryRaw: async () => [],
    user: {
      findUniqueOrThrow: async () => ({ ...stored, twoFactor: null }),
      count: async () => stored.confirmedRows,
      updateMany: async () => ({ count: 1 }),
    },
    account: { findFirst: async () => ({ id: "password-account" }) },
    session: { count: async () => 1, deleteMany: deleteSessions },
    twoFactor: { findUnique: findFactor },
    verification: {
      createMany: async () => ({ count: 1 }),
      deleteMany: async () => ({ count: 1 }),
    },
  };
  return { prisma: client };
});
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import {
  twoFactorRulesPlugin,
  withOneAttemptAtATime,
} from "../two-factor-rules-plugin";
import { endpointAuthContext, SESSION_EXPIRED } from "./auth-endpoint-context";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ONE_MS_AGO = new Date("2027-01-15T09:59:59.999Z");
const IN_ONE_MS = new Date("2027-01-15T10:00:00.001Z");
const BACKUP = "/two-factor/verify-backup-code";
const DISABLE = "/two-factor/disable";
const ENABLE = "/two-factor/enable";
const TOTP = "/two-factor/verify-totp";
const APP_CODE = "559145";
const SESSION_USER = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const CHALLENGED_USER = "8c1f3b63-1a4d-4c9b-8b69-2a3a5e7a8b02";
const NO_CHALLENGE = {
  statusCode: 401,
  body: { code: "INVALID_TWO_FACTOR_COOKIE" },
};

interface Browser {
  sessionEnds?: Date;
  challengeEnds?: Date;
}

async function cookiesOf(browser: Browser, secret: string): Promise<string> {
  const cookies: string[] = [];
  if (browser.sessionEnds) {
    cookies.push(
      await serializeSignedCookie(
        "better-auth.session_token",
        "session-token",
        secret,
      ),
    );
  }
  if (browser.challengeEnds) {
    cookies.push(
      await serializeSignedCookie(
        "better-auth.two_factor",
        "2fa-challenge",
        secret,
      ),
    );
  }
  return cookies.join("; ");
}

async function requestOf(
  path: string,
  browser: Browser,
  body: Record<string, unknown> = { code: "aB3dE-fG7hJ" },
) {
  const context = await endpointAuthContext();
  const internalAdapter = {
    ...context.internalAdapter,
    findSession: async (token: string) =>
      token === "session-token"
        ? { session: { userId: SESSION_USER, expiresAt: browser.sessionEnds } }
        : null,
    findVerificationValue: async (identifier: string) =>
      identifier === "2fa-challenge"
        ? { value: CHALLENGED_USER, expiresAt: browser.challengeEnds }
        : null,
    reserveVerificationValue: async () => stored.codeUnused,
  };
  return {
    path,
    body,
    headers: new Headers({
      cookie: `theme=dark; ${await cookiesOf(browser, context.secret)}`,
    }),
    context: { ...context, internalAdapter },
  } as unknown as GenericEndpointContext;
}

type Endpoint = (ctx: GenericEndpointContext) => Promise<unknown>;

const checked: Endpoint = async () => "checked by better-auth";

function guardedEndpoint(path: string, run: Endpoint): Endpoint {
  const { endpoints } = withOneAttemptAtATime({
    id: "fixture",
    endpoints: { endpoint: Object.assign(run, { path }) as never },
  });
  return endpoints.endpoint as unknown as Endpoint;
}

async function dispatch(
  request: GenericEndpointContext,
  run: Endpoint,
): Promise<unknown> {
  const { path } = request as unknown as { path: string };
  const hook = twoFactorRulesPlugin.hooks.before.find(({ matcher }) =>
    matcher(request as never),
  );
  const added = (await hook?.handler(request as never)) as {
    context: { body?: object };
  };
  return guardedEndpoint(
    path,
    run,
  )({
    ...request,
    ...added.context,
    body: { ...request.body, ...added.context.body },
  });
}

async function send(
  path: string,
  browser: Browser,
  options: { body?: Record<string, unknown>; run?: Endpoint } = {},
): Promise<unknown> {
  const request = await requestOf(path, browser, options.body);
  return dispatch(request, options.run ?? (async (ctx) => checked(ctx)));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  findFactor.mockReset().mockResolvedValue({ lockedUntil: null });
  deleteSessions.mockReset().mockResolvedValue({ count: 1 });
  Object.assign(stored, {
    emailVerified: true,
    twoFactorEnabled: false,
    confirmedRows: 1,
    codeUnused: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the session a request is made with", () => {
  it.each([
    ["ends later", IN_ONE_MS],
    ["ends at this very moment", NOW],
  ])("counts when it %s", async (_case, sessionEnds) => {
    expect(await send(DISABLE, { sessionEnds })).toBe("checked by better-auth");
  });

  it("does not count when it has ended", async () => {
    await expect(
      send(DISABLE, { sessionEnds: ONE_MS_AGO }),
    ).rejects.toMatchObject({
      statusCode: 401,
      body: { code: "UNAUTHORIZED" },
    });
  });

  it("does not hide the waiting sign-in once it has ended", async () => {
    expect(
      await send(BACKUP, { sessionEnds: ONE_MS_AGO, challengeEnds: IN_ONE_MS }),
    ).toBe("checked by better-auth");
    expect(findFactor.mock.calls).toEqual([
      [{ where: { userId: CHALLENGED_USER }, select: { lockedUntil: true } }],
    ]);
  });
});

describe("a sign-in that waits for a code", () => {
  it("goes on until its last millisecond", async () => {
    expect(await send(BACKUP, { challengeEnds: IN_ONE_MS })).toBe(
      "checked by better-auth",
    );
  });

  it.each([
    ["at its end", NOW],
    ["after its end", ONE_MS_AGO],
  ])("is refused %s with 401", async (_case, challengeEnds) => {
    await expect(send(BACKUP, { challengeEnds })).rejects.toMatchObject(
      NO_CHALLENGE,
    );
    expect(findFactor).not.toHaveBeenCalled();
  });
});

describe("the lock of the factor", () => {
  it("refuses a code until its last millisecond", async () => {
    findFactor.mockResolvedValue({ lockedUntil: IN_ONE_MS });

    await expect(
      send(BACKUP, { challengeEnds: IN_ONE_MS }),
    ).rejects.toMatchObject({
      statusCode: 429,
      body: { code: "ACCOUNT_TEMPORARILY_LOCKED" },
    });
  });

  it("lets a code be checked from its end on", async () => {
    findFactor.mockResolvedValue({ lockedUntil: NOW });

    expect(await send(BACKUP, { challengeEnds: IN_ONE_MS })).toBe(
      "checked by better-auth",
    );
  });

  it("of a factor reset meanwhile does not exist, and better-auth answers", async () => {
    findFactor.mockResolvedValue(null);

    expect(await send(BACKUP, { challengeEnds: IN_ONE_MS })).toBe(
      "checked by better-auth",
    );
  });
});

describe("a request without a session and without a waiting sign-in", () => {
  it.each([ENABLE, DISABLE])("to %s answers 401", async (path) => {
    await expect(send(path, {})).rejects.toMatchObject({
      statusCode: 401,
      body: { code: "UNAUTHORIZED" },
    });
  });

  it.each([TOTP, BACKUP])("to %s answers 401", async (path) => {
    await expect(send(path, {})).rejects.toMatchObject(NO_CHALLENGE);
  });

  it.each([ENABLE, DISABLE])(
    "to %s is refused also while a sign-in waits for a code",
    async (path) => {
      await expect(
        send(path, { challengeEnds: IN_ONE_MS }),
      ).rejects.toMatchObject({ statusCode: 401 });
    },
  );
});

describe("a signed-in user", () => {
  const SIGNED_IN = { sessionEnds: IN_ONE_MS };

  it("starts the setup only with a confirmed email address", async () => {
    expect(await send(ENABLE, SIGNED_IN)).toBe("checked by better-auth");

    stored.emailVerified = false;

    await expect(send(ENABLE, SIGNED_IN)).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "TWO_FACTOR_EMAIL_NOT_VERIFIED" },
    });
  });

  it("cannot start the setup while the factor is on", async () => {
    stored.twoFactorEnabled = true;

    await expect(send(ENABLE, SIGNED_IN)).rejects.toMatchObject({
      statusCode: 400,
      body: { code: "TOTP_ALREADY_ENABLED" },
    });
  });

  it("can turn the factor off with an unconfirmed address and a locked factor", async () => {
    Object.assign(stored, { emailVerified: false, twoFactorEnabled: true });
    findFactor.mockResolvedValue({ lockedUntil: IN_ONE_MS });

    expect(await send(DISABLE, SIGNED_IN)).toBe("checked by better-auth");
  });

  it.each([TOTP, BACKUP])(
    "with the factor on cannot test codes on %s, even with a sign-in waiting in the same browser",
    async (path) => {
      stored.twoFactorEnabled = true;

      await expect(
        send(path, { ...SIGNED_IN, challengeEnds: IN_ONE_MS }),
      ).rejects.toMatchObject({
        statusCode: 403,
        body: { code: "TWO_FACTOR_NOT_PENDING" },
      });
    },
  );
});

describe("an app code used before", () => {
  const WAITING = { challengeEnds: IN_ONE_MS };

  it("is refused before better-auth sees it", async () => {
    stored.codeUnused = false;

    await expect(
      send(TOTP, WAITING, { body: { code: APP_CODE } }),
    ).rejects.toMatchObject({
      statusCode: 401,
      body: { code: "INVALID_CODE" },
    });
  });

  it("sent as a backup code is left to better-auth", async () => {
    stored.codeUnused = false;

    expect(await send(BACKUP, WAITING, { body: { code: APP_CODE } })).toBe(
      "checked by better-auth",
    );
  });
});

describe("what better-auth sees of the request", () => {
  function cookieNames(ctx: GenericEndpointContext): string[] {
    return (ctx.headers?.get("cookie") ?? "")
      .split(";")
      .map((pair) => pair.trim().split("=")[0] ?? "")
      .sort();
  }

  const seen: Endpoint = async (ctx) => ({
    cookies: cookieNames(ctx),
    body: ctx.body,
  });

  it("is only the session when it was used, not the waiting sign-in", async () => {
    expect(
      await send(
        DISABLE,
        { sessionEnds: IN_ONE_MS, challengeEnds: IN_ONE_MS },
        { run: seen, body: { password: "typed" } },
      ),
    ).toEqual({
      cookies: ["better-auth.session_token", "theme"],
      body: { password: "typed" },
    });
  });

  it("is only the waiting sign-in when it was used, and never a trusted device or a spent code", async () => {
    expect(
      await send(
        BACKUP,
        { sessionEnds: ONE_MS_AGO, challengeEnds: IN_ONE_MS },
        {
          run: seen,
          body: { code: "x", trustDevice: true, disableSession: true },
        },
      ),
    ).toEqual({
      cookies: ["better-auth.two_factor", "theme"],
      body: { code: "x", trustDevice: false, disableSession: false },
    });
  });

  it("comes from the request when no separate headers are given", async () => {
    const { headers, ...rest } = await requestOf(DISABLE, {
      sessionEnds: IN_ONE_MS,
      challengeEnds: IN_ONE_MS,
    });
    const request = new Request("http://localhost:3000", { headers });

    expect(
      await dispatch({ ...rest, request } as GenericEndpointContext, seen),
    ).toMatchObject({ cookies: ["better-auth.session_token", "theme"] });
  });
});

describe("a right first code whose factor was reset meanwhile", () => {
  const SIGNED_IN = { sessionEnds: IN_ONE_MS };

  it("ends the new session and leaves it to no later hook", async () => {
    stored.confirmedRows = 0;
    const request = await requestOf(TOTP, SIGNED_IN, { code: APP_CODE });
    const { context } = request;
    context.setNewSession = (session) => {
      context.newSession = session;
    };

    await expect(
      dispatch(request, async () => {
        context.setNewSession({ session: { id: "new-session" } } as never);
        return "confirmed";
      }),
    ).rejects.toMatchObject(SESSION_EXPIRED);

    expect(deleteSessions.mock.calls).toEqual([
      [{ where: { id: "new-session" } }],
    ]);
    expect(context.newSession).toBeNull();
  });

  it("is refused the same way when no session was created", async () => {
    stored.confirmedRows = 0;

    await expect(
      send(TOTP, SIGNED_IN, { body: { code: APP_CODE } }),
    ).rejects.toMatchObject(SESSION_EXPIRED);

    expect(deleteSessions).not.toHaveBeenCalled();
  });

  it("is accepted when the factor is confirmed", async () => {
    expect(await send(TOTP, SIGNED_IN, { body: { code: APP_CODE } })).toBe(
      "checked by better-auth",
    );
  });
});

describe("a request that does not confirm a first code", () => {
  it.each([
    ["starting the setup", ENABLE, { sessionEnds: IN_ONE_MS }],
    ["a sign-in with an app code", TOTP, { challengeEnds: IN_ONE_MS }],
    ["a sign-in with a backup code", BACKUP, { challengeEnds: IN_ONE_MS }],
  ])(
    "%s is not refused for a factor that is not confirmed",
    async (_case, path, browser) => {
      stored.confirmedRows = 0;

      expect(await send(path, browser)).toBe("checked by better-auth");
    },
  );
});

describe("withOneAttemptAtATime", () => {
  it("does not run a guarded endpoint whose before hook was skipped", async () => {
    const run = vi.fn(checked);
    const request = await requestOf(DISABLE, { sessionEnds: IN_ONE_MS });

    await expect(guardedEndpoint(DISABLE, run)(request)).rejects.toThrow(
      DISABLE,
    );

    expect(run).not.toHaveBeenCalled();
  });

  it("keeps the rest of the plugin and leaves its other endpoints as they are", () => {
    const uri = Object.assign(async () => "uri", {
      path: "/two-factor/get-totp-uri",
    });
    const withoutPath = Object.assign(async () => "server only", {});
    const plugin = {
      id: "two-factor",
      endpoints: { uri: uri as never, withoutPath: withoutPath as never },
    };

    const wrapped = withOneAttemptAtATime(plugin);

    expect(wrapped.id).toBe("two-factor");
    expect(Object.keys(wrapped.endpoints)).toEqual(["uri", "withoutPath"]);
    expect(wrapped.endpoints.uri).toBe(uri);
    expect(wrapped.endpoints.withoutPath).toBe(withoutPath);
  });

  it("accepts a plugin without endpoints", () => {
    expect(withOneAttemptAtATime({ id: "plain" })).toEqual({
      id: "plain",
      endpoints: {},
    });
  });
});

describe("the requests the rules apply to", () => {
  function rulesFor(path: string | undefined): number {
    return twoFactorRulesPlugin.hooks.before.filter(({ matcher }) =>
      matcher({ path } as never),
    ).length;
  }

  it.each([
    "/sign-in/email",
    "/sign-in/social",
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
  ])("%s has one rule", (path) => {
    expect(rulesFor(path)).toBe(1);
  });

  it.each([
    "/sign-up/email",
    "/custom/sign-in/",
    "/change-password",
    "/two-factor/get-totp-uri",
    "/two-factor/generate-backup-codes",
    undefined,
  ])("%s has none", (path) => {
    expect(rulesFor(path)).toBe(0);
  });
});
