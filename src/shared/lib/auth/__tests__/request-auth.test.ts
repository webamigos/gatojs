// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockRedirect,
  mockLogger,
  sessions,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  sessions: new Map<string, unknown>(),
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      (await import("@/test/request-scope")).currentRequestHeaders() ??
      new Headers({ cookie: "session=request-u-1" }),
  ),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
  },
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { withRequest } from "@/test/request-scope";
import { getAdminUserOrNull } from "../helpers";
import { getOrgContext, NoOrganizationError } from "../org-context";

const requestAuth = () => import("../request-auth");

const COOKIE_U1 = "session=request-u-1";
const COOKIE_U2 = "session=request-u-2";

const CONTEXT_U1_ORG1 = {
  userId: "u-1",
  organizationId: "org-1",
  orgRole: "admin",
  memberRole: "admin",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

function cookieOf(call: unknown[]): string | null {
  const [options] = call as [{ headers: Headers }];
  return options.headers.get("cookie");
}

function storeSession(
  cookie: string,
  input: { userId: string; activeOrganizationId: string | null; role?: string },
) {
  sessions.set(cookie, {
    user: { id: input.userId, role: input.role ?? "user" },
    session: { activeOrganizationId: input.activeOrganizationId },
  });
}

function captureRecords(): { kind: string; data: Record<string, unknown> }[] {
  const records: { kind: string; data: Record<string, unknown> }[] = [];
  installDevtoolsSink(
    {
      record(kind, data) {
        records.push({ kind, data: data as Record<string, unknown> });
      },
    },
    () => undefined,
  );
  return records;
}

function holdSessionReads(): () => void {
  let release = () => undefined as void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const readStoredSession = mockGetSession.getMockImplementation();
  mockGetSession.mockImplementation(async (options: { headers: Headers }) => {
    await gate;
    return readStoredSession?.(options);
  });
  return release;
}

// WHY: vitest 4 hands the real module to the second of two overlapping dynamic imports of a mocked one,
// so a concurrent call starts only after the first call has reached the session read.
async function untilSessionReadStarted(): Promise<void> {
  await vi.waitFor(() => expect(mockGetSession).toHaveBeenCalled());
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

function request<T>(run: () => Promise<T>, cookie = COOKIE_U1): Promise<T> {
  return withRequest(run, new Headers({ cookie }));
}

beforeEach(() => {
  vi.clearAllMocks();
  sessions.clear();
  mockGetSession.mockImplementation(async (options: { headers: Headers }) => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    return sessions.get(options.headers.get("cookie") ?? "") ?? null;
  });
  mockMemberFindFirst.mockImplementation(
    async (args: { where: { organizationId: string } }) => ({
      role: args.where.organizationId === "org-2" ? "member" : "admin",
      organization: { timezone: "Europe/Warsaw" },
    }),
  );
  mockOrganizationFindUnique.mockResolvedValue({ timezone: null });
  storeSession(COOKIE_U1, { userId: "u-1", activeOrganizationId: "org-1" });
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("getOrgContext inside one request", () => {
  it("reads the session and the membership once for two calls and returns the same context", async () => {
    const [first, second] = await request(async () => [
      await getOrgContext(),
      await getOrgContext(),
    ]);

    expect(first).toEqual(CONTEXT_U1_ORG1);
    expect(second).toEqual(CONTEXT_U1_ORG1);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockMemberFindFirst).toHaveBeenCalledTimes(1);
  });

  it("keeps the authoritative read that skips the cookie cache", async () => {
    await request(async () => {
      await getOrgContext();
      await getOrgContext();
    });

    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledWith(
      expect.objectContaining({ query: { disableCookieCache: true } }),
    );
  });

  it("shares one session read between two concurrent calls", async () => {
    const release = holdSessionReads();

    const [first, second] = await request(async () => {
      const pending = getOrgContext();
      await untilSessionReadStarted();
      const overlapping = getOrgContext();
      await tick();
      release();
      return Promise.all([pending, overlapping]);
    });

    expect(first).toEqual(CONTEXT_U1_ORG1);
    expect(second).toEqual(CONTEXT_U1_ORG1);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("records one ok context entry in the dev console for two calls", async () => {
    const records = captureRecords();

    await request(async () => {
      await getOrgContext();
      await getOrgContext();
    });

    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "ok",
          userId: "u-1",
          organizationId: "org-1",
          orgRole: "admin",
          memberRole: "admin",
          roleKnown: true,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });
});

describe("getOrgContext and getAdminUserOrNull share the session read", () => {
  beforeEach(() => {
    storeSession(COOKIE_U1, {
      userId: "u-1",
      activeOrganizationId: "org-1",
      role: "admin",
    });
  });

  it("getOrgContext then getAdminUserOrNull reads the session once", async () => {
    const admin = await request(async () => {
      await getOrgContext();
      return getAdminUserOrNull();
    });

    expect(admin).toEqual({ id: "u-1", role: "admin" });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledWith(
      expect.objectContaining({ query: { disableCookieCache: true } }),
    );
  });

  it("getAdminUserOrNull then getOrgContext reads the session once", async () => {
    const context = await request(async () => {
      await getAdminUserOrNull();
      return getOrgContext();
    });

    expect(context).toEqual({ ...CONTEXT_U1_ORG1, userRole: "admin" });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("getAdminUserOrNull twice reads the session once and refuses a plain user both times", async () => {
    storeSession(COOKIE_U1, { userId: "u-1", activeOrganizationId: "org-1" });

    const [first, second] = await request(async () => [
      await getAdminUserOrNull(),
      await getAdminUserOrNull(),
    ]);

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });
});

describe("readAuthoritativeSession", () => {
  it("returns the session read with the request headers and without the cookie cache", async () => {
    const { readAuthoritativeSession } = await requestAuth();

    const session = await request(() => readAuthoritativeSession());

    expect(session).toEqual({
      user: { id: "u-1", role: "user" },
      session: { activeOrganizationId: "org-1" },
    });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledWith(
      expect.objectContaining({ query: { disableCookieCache: true } }),
    );
    expect(cookieOf(mockGetSession.mock.calls[0] as unknown[])).toBe(COOKIE_U1);
  });

  it("reads once for two calls in one request and once more after forgetRequestAuth", async () => {
    const { readAuthoritativeSession, forgetRequestAuth } = await requestAuth();

    await request(async () => {
      await readAuthoritativeSession();
      await readAuthoritativeSession();
      expect(mockGetSession).toHaveBeenCalledTimes(1);
      forgetRequestAuth();
      await readAuthoritativeSession();
      await readAuthoritativeSession();
    });

    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it("returns null for a request without a session and reads it once", async () => {
    const { readAuthoritativeSession } = await requestAuth();

    const [first, second] = await request(
      async () => [
        await readAuthoritativeSession(),
        await readAuthoritativeSession(),
      ],
      "session=unknown",
    );

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("reads on every call outside a request", async () => {
    const { readAuthoritativeSession } = await requestAuth();

    await readAuthoritativeSession();
    await readAuthoritativeSession();

    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });
});

describe("request isolation", () => {
  beforeEach(() => {
    storeSession(COOKIE_U2, { userId: "u-2", activeOrganizationId: "org-2" });
  });

  it("two parallel requests each get their own context and their own session read", async () => {
    const release = holdSessionReads();

    const [first, second] = await Promise.all([
      request(() => getOrgContext(), COOKIE_U1),
      request(async () => {
        await untilSessionReadStarted();
        const pending = getOrgContext();
        await tick();
        release();
        return pending;
      }, COOKIE_U2),
    ]);

    expect(first).toEqual(CONTEXT_U1_ORG1);
    expect(second).toEqual({
      userId: "u-2",
      organizationId: "org-2",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
    expect(mockGetSession).toHaveBeenCalledTimes(2);
    expect(
      mockGetSession.mock.calls.map((call) => cookieOf(call)).sort(),
    ).toEqual([COOKIE_U1, COOKIE_U2]);
  });

  it("two sequential requests of the same user read the session twice", async () => {
    await request(() => getOrgContext());
    await request(() => getOrgContext());

    expect(mockGetSession).toHaveBeenCalledTimes(2);
    expect(mockMemberFindFirst).toHaveBeenCalledTimes(2);
  });

  it("a later request sees a change made between requests", async () => {
    await request(() => getOrgContext());
    storeSession(COOKIE_U1, { userId: "u-1", activeOrganizationId: "org-2" });

    const context = await request(() => getOrgContext());

    expect(context).toMatchObject({ organizationId: "org-2" });
  });

  it("outside any request two calls read the session twice", async () => {
    await getOrgContext();
    await getOrgContext();

    expect(mockGetSession).toHaveBeenCalledTimes(2);
    expect(mockMemberFindFirst).toHaveBeenCalledTimes(2);
  });

  it("forgetRequestAuth in one request does not make a parallel request read again", async () => {
    const { forgetRequestAuth } = await requestAuth();
    let otherReadOnce = () => undefined as void;
    const otherHasRead = new Promise<void>((resolve) => {
      otherReadOnce = resolve;
    });
    let forgotten = () => undefined as void;
    const hasForgotten = new Promise<void>((resolve) => {
      forgotten = resolve;
    });

    await Promise.all([
      request(async () => {
        await otherHasRead;
        forgetRequestAuth();
        forgotten();
      }, COOKIE_U1),
      request(async () => {
        await getOrgContext();
        otherReadOnce();
        await hasForgotten;
        await getOrgContext();
      }, COOKIE_U2),
    ]);

    expect(mockGetSession.mock.calls.map((call) => cookieOf(call))).toEqual([
      COOKIE_U2,
    ]);
  });

  it("forgetRequestAuth outside a request does not throw and reads stay uncached", async () => {
    const { forgetRequestAuth } = await requestAuth();

    expect(() => forgetRequestAuth()).not.toThrow();
    await getOrgContext();
    await getOrgContext();

    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });
});

describe("forgetRequestAuth", () => {
  it("after the active organization changes and forgetRequestAuth, the next call reads org-2", async () => {
    const { forgetRequestAuth } = await requestAuth();

    const [before, after] = await request(async () => {
      const first = await getOrgContext();
      storeSession(COOKIE_U1, {
        userId: "u-1",
        activeOrganizationId: "org-2",
      });
      forgetRequestAuth();
      return [first, await getOrgContext()];
    });

    expect(before).toEqual(CONTEXT_U1_ORG1);
    expect(after).toEqual({
      userId: "u-1",
      organizationId: "org-2",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
    expect(mockGetSession).toHaveBeenCalledTimes(2);
    expect(mockMemberFindFirst).toHaveBeenLastCalledWith({
      where: { organizationId: "org-2", userId: "u-1" },
      select: { role: true, organization: { select: { timezone: true } } },
    });
  });

  it("without forgetRequestAuth the same request keeps org-1", async () => {
    const [before, after] = await request(async () => {
      const first = await getOrgContext();
      storeSession(COOKIE_U1, {
        userId: "u-1",
        activeOrganizationId: "org-2",
      });
      return [first, await getOrgContext()];
    });

    expect(before).toMatchObject({ organizationId: "org-1" });
    expect(after).toMatchObject({ organizationId: "org-1" });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("two bumps in a row each lead to a fresh read", async () => {
    const { forgetRequestAuth } = await requestAuth();

    await request(async () => {
      await getOrgContext();
      forgetRequestAuth();
      await getOrgContext();
      forgetRequestAuth();
      await getOrgContext();
    });

    expect(mockGetSession).toHaveBeenCalledTimes(3);
  });

  it("getAdminUserOrNull reads again after forgetRequestAuth", async () => {
    const { forgetRequestAuth } = await requestAuth();

    await request(async () => {
      await getAdminUserOrNull();
      forgetRequestAuth();
      await getAdminUserOrNull();
    });

    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it("records a new dev console context entry after forgetRequestAuth", async () => {
    const { forgetRequestAuth } = await requestAuth();
    const records = captureRecords();

    await request(async () => {
      await getOrgContext();
      await getOrgContext();
      forgetRequestAuth();
      await getOrgContext();
    });

    expect(records.map((record) => record.data.outcome)).toEqual(["ok", "ok"]);
  });
});

describe("service mode inside one request", () => {
  it("a superadmin without membership gets the service-mode context once and the second call reads nothing", async () => {
    storeSession(COOKIE_U1, {
      userId: "root",
      activeOrganizationId: "org-9",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);

    const [first, second] = await request(async () => [
      await getOrgContext(),
      await getOrgContext(),
    ]);

    const serviceContext = {
      userId: "root",
      organizationId: "org-9",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      impersonatedBy: null,
      timezone: "UTC",
    };
    expect(first).toEqual(serviceContext);
    expect(second).toEqual(serviceContext);
    expect(mockOrganizationFindUnique).toHaveBeenCalledTimes(1);
    expect(mockMemberFindFirst).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });
});

describe("rejections inside one request", () => {
  it("without an active organization both calls reject with NoOrganizationError and the dev console records one entry", async () => {
    storeSession(COOKIE_U1, { userId: "u-1", activeOrganizationId: null });
    const records = captureRecords();

    const outcomes = await request(async () => [
      await getOrgContext().catch((error: unknown) => error),
      await getOrgContext().catch((error: unknown) => error),
    ]);

    expect(outcomes[0]).toBeInstanceOf(NoOrganizationError);
    expect(outcomes[1]).toBeInstanceOf(NoOrganizationError);
    expect(records).toHaveLength(1);
    expect(records[0]).toEqual({
      kind: "context",
      data: {
        outcome: "no-organization",
        userId: "u-1",
        organizationId: null,
        orgRole: null,
        memberRole: null,
        roleKnown: expect.any(Boolean),
        userRole: "user",
        serviceMode: false,
      },
    });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("a non-member of the active organization is refused twice with one membership lookup", async () => {
    mockMemberFindFirst.mockResolvedValue(null);

    const outcomes = await request(async () => [
      await getOrgContext().catch((error: unknown) => error),
      await getOrgContext().catch((error: unknown) => error),
    ]);

    expect(outcomes[0]).toBeInstanceOf(NoOrganizationError);
    expect(outcomes[1]).toBeInstanceOf(NoOrganizationError);
    expect(mockMemberFindFirst).toHaveBeenCalledTimes(1);
    expect(mockOrganizationFindUnique).not.toHaveBeenCalled();
  });

  it("without a session both calls redirect to sign-in and the session is read once", async () => {
    const outcomes = await request(
      async () => [
        await getOrgContext().catch((error: unknown) => error),
        await getOrgContext().catch((error: unknown) => error),
      ],
      "session=unknown",
    );

    expect(outcomes[0]).toMatchObject({ message: "NEXT_REDIRECT" });
    expect(outcomes[1]).toMatchObject({ message: "NEXT_REDIRECT" });
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockMemberFindFirst).not.toHaveBeenCalled();
  });

  it("a failing session read rejects both calls with that error and is retried after forgetRequestAuth", async () => {
    const { forgetRequestAuth } = await requestAuth();
    mockGetSession.mockRejectedValueOnce(new Error("session store down"));

    const [first, second, retried] = await request(async () => {
      const a = await getOrgContext().catch((error: unknown) => error);
      const b = await getOrgContext().catch((error: unknown) => error);
      forgetRequestAuth();
      return [a, b, await getOrgContext()];
    });

    expect(first).toMatchObject({ message: "session store down" });
    expect(second).toMatchObject({ message: "session store down" });
    expect(retried).toEqual(CONTEXT_U1_ORG1);
    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it("a failing membership lookup rejects getOrgContext with that error", async () => {
    mockMemberFindFirst.mockRejectedValueOnce(new Error("database down"));

    await expect(request(() => getOrgContext())).rejects.toThrow(
      "database down",
    );
  });
});
