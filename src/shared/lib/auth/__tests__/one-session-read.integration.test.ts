import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";

const { browserCookies } = vi.hoisted(() => ({
  browserCookies: new Map<string, string>(),
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      (await import("@/test/request-scope")).currentRequestHeaders() ??
      new Headers(),
  ),
  cookies: vi.fn(async () => ({
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (value === "" || options?.maxAge === 0) {
        browserCookies.delete(name);
      } else {
        browserCookies.set(name, encodeURIComponent(value));
      }
    },
  })),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));

import { getSwitchableOrganizationsQuery } from "@/features/organizations/services/queries/switchable-organizations-query";
import { startImpersonationCommand } from "@/features/users/services/commands/start-impersonation-command";
import { auth } from "@/shared/lib/auth";
import {
  getCurrentUser,
  getCurrentUserWithImpersonation,
  getImpersonatedByUserId,
  requireUser,
} from "@/shared/lib/auth/helpers";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { withRequest } from "@/test/request-scope";

const GET_SESSION_URL = "http://localhost:3000/api/auth/get-session";
const NO_SHELL_USER = {
  user: null,
  impersonatedBy: null,
  expiresAt: null,
  impersonationReason: null,
};

let world: {
  annId: string;
  bobId: string;
  rootId: string;
  acmeId: string;
  betaId: string;
};

async function signIn(
  userId: string,
  activeOrganizationId: string,
  impersonatedBy: string | null = null,
): Promise<{ sessionId: string; cookie: string }> {
  const { id: sessionId } = await createSession({
    userId,
    activeOrganizationId,
  });
  const { token } = await prisma.session.update({
    where: { id: sessionId },
    data: { impersonatedBy },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return { sessionId, cookie: signed.split(";")[0] ?? "" };
}

async function withSessionCache(tokenCookie: string): Promise<string> {
  const response = await auth.handler(
    new Request(GET_SESSION_URL, { headers: { cookie: tokenCookie } }),
  );
  const dataCookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .find((entry) => entry.startsWith("better-auth.session_data="));
  expect(dataCookie).toBeDefined();
  return `${tokenCookie}; ${dataCookie}`;
}

async function nameInSessionCache(cookie: string): Promise<string | null> {
  const response = await auth.handler(
    new Request(GET_SESSION_URL, { headers: { cookie } }),
  );
  const session = (await response.json()) as { user: { name: string } } | null;
  return session?.user.name ?? null;
}

function request<T>(cookie: string, run: () => Promise<T>): Promise<T> {
  return withRequest(run, new Headers({ cookie }));
}

function storeInBrowser(cookie: string): void {
  browserCookies.clear();
  for (const pair of cookie.split("; ")) {
    const separator = pair.indexOf("=");
    browserCookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

function browserCookieHeader(): string {
  return [...browserCookies]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

beforeEach(async () => {
  browserCookies.clear();
  await resetDatabase();
  const ann = await createUser({ email: "ann@acme.example" });
  const bob = await createUser({ email: "bob@beta.example" });
  const root = await createUser({
    email: "root@service.example",
    role: "superadmin",
  });
  await prisma.user.update({ where: { id: ann.id }, data: { name: "Ann" } });
  await prisma.user.update({ where: { id: bob.id }, data: { name: "Bob" } });
  const acme = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ann.id, role: "member" },
      { userId: root.id, role: "owner" },
    ],
  });
  const beta = await createOrganization({
    name: "Beta",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "member" }],
  });
  world = {
    annId: ann.id,
    bobId: bob.id,
    rootId: root.id,
    acmeId: acme.id,
    betaId: beta.id,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the session read of one render", () => {
  it.each([
    [
      "one after the other",
      async () => [
        await getOrgContext(),
        await getCurrentUserWithImpersonation(),
        await getSwitchableOrganizationsQuery(),
      ],
    ],
    [
      "at the same time",
      () =>
        Promise.all([
          getOrgContext(),
          getCurrentUserWithImpersonation(),
          getSwitchableOrganizationsQuery(),
        ]),
    ],
  ])(
    "is one uncached read for the context, the user and the switcher started %s",
    async (_order, readShell) => {
      const { cookie } = await signIn(world.annId, world.acmeId);
      const cached = await withSessionCache(cookie);
      const getSession = vi.spyOn(auth.api, "getSession");

      const [context, shellUser, organizations] = await request(
        cached,
        readShell as () => Promise<unknown[]>,
      );

      expect(context).toMatchObject({
        userId: world.annId,
        organizationId: world.acmeId,
      });
      expect(shellUser).toMatchObject({
        user: { id: world.annId, name: "Ann" },
        impersonatedBy: null,
      });
      expect(organizations).toEqual([
        { id: world.acmeId, name: "Acme", isMember: true },
      ]);
      expect(getSession).toHaveBeenCalledTimes(1);
      expect(getSession).toHaveBeenCalledWith(
        expect.objectContaining({ query: { disableCookieCache: true } }),
      );
    },
  );
});

describe("a deleted session with a valid cookie cache", () => {
  let staleCookie: string;

  beforeEach(async () => {
    const { sessionId, cookie } = await signIn(world.annId, world.acmeId);
    staleCookie = await withSessionCache(cookie);
    await prisma.session.delete({ where: { id: sessionId } });
  });

  it("is still answered from the cookie by the get-session endpoint", async () => {
    expect(await nameInSessionCache(staleCookie)).toBe("Ann");
  });

  it("gives no current user and an empty shell user", async () => {
    expect(await request(staleCookie, getCurrentUser)).toBeNull();
    expect(await request(staleCookie, getCurrentUserWithImpersonation)).toEqual(
      NO_SHELL_USER,
    );
  });

  it("is redirected to sign-in by requireUser", async () => {
    await expect(request(staleCookie, requireUser)).rejects.toMatchObject({
      message: "NEXT_REDIRECT",
      args: { href: "/sign-in", locale: "en" },
    });
  });

  it("gives the switcher no organizations", async () => {
    expect(await request(staleCookie, getSwitchableOrganizationsQuery)).toEqual(
      [],
    );
  });
});

describe("a user changed in the database while the cookie keeps the old one", () => {
  it("is shown with the new name", async () => {
    const { cookie } = await signIn(world.annId, world.acmeId);
    const oldCookie = await withSessionCache(cookie);
    const before = await request(oldCookie, getCurrentUserWithImpersonation);
    await prisma.user.update({
      where: { id: world.annId },
      data: { name: "Anna" },
    });

    const shellUser = await request(oldCookie, getCurrentUserWithImpersonation);
    const user = await request(oldCookie, getCurrentUser);

    expect(before.user?.name).toBe("Ann");
    expect(await nameInSessionCache(oldCookie)).toBe("Ann");
    expect(shellUser.user?.name).toBe("Anna");
    expect(user?.name).toBe("Anna");
  });

  it("no longer sees every organization in the switcher after losing the superadmin role", async () => {
    const { cookie } = await signIn(world.rootId, world.acmeId);
    const oldCookie = await withSessionCache(cookie);
    const before = await request(oldCookie, getSwitchableOrganizationsQuery);
    await prisma.user.update({
      where: { id: world.rootId },
      data: { role: "user" },
    });

    const after = await request(oldCookie, getSwitchableOrganizationsQuery);

    expect(before).toEqual([
      { id: world.acmeId, name: "Acme", isMember: true },
      { id: world.betaId, name: "Beta", isMember: false },
    ]);
    expect(after).toEqual([{ id: world.acmeId, name: "Acme", isMember: true }]);
  });
});

describe("an impersonation that ended in the database while the cookie keeps it", () => {
  let sessionId: string;
  let oldCookie: string;

  beforeEach(async () => {
    const session = await signIn(world.annId, world.acmeId, world.rootId);
    sessionId = session.sessionId;
    oldCookie = await withSessionCache(session.cookie);
    expect(await request(oldCookie, getImpersonatedByUserId)).toBe(
      world.rootId,
    );
  });

  it("is not shown when its session row is deleted", async () => {
    await prisma.session.delete({ where: { id: sessionId } });

    expect(await request(oldCookie, getImpersonatedByUserId)).toBeNull();
    expect(await request(oldCookie, getCurrentUserWithImpersonation)).toEqual(
      NO_SHELL_USER,
    );
  });

  it("is not shown when the row no longer names an impersonator", async () => {
    await prisma.session.update({
      where: { id: sessionId },
      data: { impersonatedBy: null },
    });

    const shellUser = await request(oldCookie, getCurrentUserWithImpersonation);

    expect(await request(oldCookie, getImpersonatedByUserId)).toBeNull();
    expect(shellUser.user?.name).toBe("Ann");
    expect(shellUser.impersonatedBy).toBeNull();
    expect(shellUser.impersonationReason).toBeNull();
  });
});

describe("a render after the action that starts an impersonation", () => {
  it("shows the new user in the banner, although the same scope had already read the superadmin", async () => {
    const { cookie } = await signIn(world.rootId, world.acmeId);
    storeInBrowser(await withSessionCache(cookie));
    const headers = new Headers({ cookie: browserCookieHeader() });

    await withRequest(async () => {
      const before = await getCurrentUserWithImpersonation();
      expect(before.user?.id).toBe(world.rootId);
      expect(before.impersonatedBy).toBeNull();

      const result = await startImpersonationCommand({
        userId: world.annId,
        reason: "TICKET-42",
      });
      expect(result).toEqual({ success: true, data: { userId: world.annId } });
      headers.set("cookie", browserCookieHeader());

      const after = await getCurrentUserWithImpersonation();
      expect(after.user?.id).toBe(world.annId);
      expect(after.user?.name).toBe("Ann");
      expect(after.impersonatedBy).toBe(world.rootId);
      expect(after.impersonationReason).toBe("TICKET-42");
      expect(await getSwitchableOrganizationsQuery()).toEqual([
        { id: world.acmeId, name: "Acme", isMember: true },
      ]);
    }, headers);
  });
});

describe("two requests at the same time", () => {
  it("each get their own user, context and organizations from their own read", async () => {
    const ann = await signIn(world.annId, world.acmeId);
    const bob = await signIn(world.bobId, world.betaId);
    const annCookie = await withSessionCache(ann.cookie);
    const bobCookie = await withSessionCache(bob.cookie);
    const getSession = vi.spyOn(auth.api, "getSession");
    const readShell = async () => {
      const [user, context, organizations] = await Promise.all([
        getCurrentUser(),
        getOrgContext(),
        getSwitchableOrganizationsQuery(),
      ]);
      return {
        name: user?.name,
        organizationId: context.organizationId,
        organizations,
      };
    };

    const [annShell, bobShell] = await Promise.all([
      request(annCookie, readShell),
      request(bobCookie, readShell),
    ]);

    expect(annShell).toEqual({
      name: "Ann",
      organizationId: world.acmeId,
      organizations: [{ id: world.acmeId, name: "Acme", isMember: true }],
    });
    expect(bobShell).toEqual({
      name: "Bob",
      organizationId: world.betaId,
      organizations: [{ id: world.betaId, name: "Beta", isMember: true }],
    });
    expect(getSession).toHaveBeenCalledTimes(2);
  });
});
