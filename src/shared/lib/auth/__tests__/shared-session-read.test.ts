// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockMemberFindMany,
  mockOrganizationFindMany,
  mockOrganizationFindUnique,
  mockSessionFind,
  mockRedirect,
  sessions,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockMemberFindMany: vi.fn(),
  mockOrganizationFindMany: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockSessionFind: vi.fn(),
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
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
      new Headers({ cookie: "session=ann" }),
  ),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst, findMany: mockMemberFindMany },
    organization: {
      findMany: mockOrganizationFindMany,
      findUnique: mockOrganizationFindUnique,
    },
    session: {
      findUnique: mockSessionFind,
      findUniqueOrThrow: mockSessionFind,
    },
  },
}));

import { getSwitchableOrganizationsQuery } from "@/features/organizations/services/queries/switchable-organizations-query";
import { withRequest } from "@/test/request-scope";
import {
  getAdminUserOrNull,
  getCurrentUser,
  getCurrentUserWithImpersonation,
  getImpersonatedByUserId,
  requireUser,
} from "../helpers";
import { getOrgContext } from "../org-context";
import { forgetRequestAuth } from "../request-auth";

const ANN_COOKIE = "session=ann";
const BOB_COOKIE = "session=bob";
const ANN = { id: "u-ann", name: "Ann", role: "admin" };
const BOB = { id: "u-bob", name: "Bob", role: "user" };

function request<T>(run: () => Promise<T>, cookie = ANN_COOKIE): Promise<T> {
  return withRequest(run, new Headers({ cookie }));
}

beforeEach(() => {
  vi.clearAllMocks();
  sessions.clear();
  sessions.set(ANN_COOKIE, {
    user: ANN,
    session: {
      id: "s-ann",
      activeOrganizationId: "org-acme",
      impersonatedBy: null,
      expiresAt: new Date("2026-12-23T12:00:00.000Z"),
    },
  });
  sessions.set(BOB_COOKIE, {
    user: BOB,
    session: {
      id: "s-bob",
      activeOrganizationId: "org-acme",
      impersonatedBy: "u-root",
      expiresAt: new Date("2026-12-23T13:00:00.000Z"),
    },
  });
  mockGetSession.mockImplementation(
    async (options: { headers: Headers }) =>
      sessions.get(options.headers.get("cookie") ?? "") ?? null,
  );
  mockMemberFindFirst.mockResolvedValue({
    role: "member",
    organization: { timezone: "Europe/Warsaw" },
  });
  mockMemberFindMany.mockResolvedValue([
    { organization: { id: "org-acme", name: "Acme" } },
  ]);
  mockOrganizationFindUnique.mockResolvedValue({ timezone: "Europe/Warsaw" });
  mockOrganizationFindMany.mockResolvedValue([
    { id: "org-acme", name: "Acme" },
  ]);
  mockSessionFind.mockResolvedValue({ impersonationReason: "TICKET-42" });
});

const READERS: [string, () => Promise<unknown>][] = [
  ["getCurrentUser", getCurrentUser],
  ["requireUser", requireUser],
  ["getImpersonatedByUserId", getImpersonatedByUserId],
  ["getCurrentUserWithImpersonation", getCurrentUserWithImpersonation],
  ["getSwitchableOrganizationsQuery", getSwitchableOrganizationsQuery],
];

describe("every session reader of the shell", () => {
  it.each(READERS)(
    "%s reads the session of the request without the cookie cache",
    async (_name, read) => {
      await request(read);

      expect(mockGetSession).toHaveBeenCalledTimes(1);
      const [options] = mockGetSession.mock.calls[0] as [
        { headers: Headers; query?: unknown },
      ];
      expect(options.query).toEqual({ disableCookieCache: true });
      expect(options.headers.get("cookie")).toBe("session=ann");
    },
  );

  it.each(READERS)(
    "%s rejects when the session cannot be read, instead of acting as signed out",
    async (_name, read) => {
      mockGetSession.mockRejectedValue(new Error("session store down"));

      await expect(request(read)).rejects.toThrow("session store down");
      expect(mockRedirect).not.toHaveBeenCalled();
    },
  );
});

describe("one render", () => {
  it("reads the session once for the context, the user and the switcher", async () => {
    const [context, shellUser, organizations] = await request(async () => [
      await getOrgContext(),
      await getCurrentUserWithImpersonation(),
      await getSwitchableOrganizationsQuery(),
    ]);

    expect(context).toMatchObject({
      userId: "u-ann",
      organizationId: "org-acme",
    });
    expect(shellUser).toEqual({
      user: { id: "u-ann", name: "Ann", role: "admin" },
      impersonatedBy: null,
      expiresAt: new Date("2026-12-23T12:00:00.000Z"),
      impersonationReason: null,
    });
    expect(organizations).toEqual([
      { id: "org-acme", name: "Acme", isMember: true },
    ]);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("reads the session once when the page asks for the user and the admin guard too", async () => {
    await request(async () => {
      await getSwitchableOrganizationsQuery();
      await getCurrentUser();
      await requireUser();
      await getImpersonatedByUserId();
      await getAdminUserOrNull();
      await getCurrentUserWithImpersonation();
    });

    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("reads the session again after forgetRequestAuth and shows the new user", async () => {
    const [before, after] = await request(async () => {
      const first = await getCurrentUserWithImpersonation();
      sessions.set(ANN_COOKIE, sessions.get(BOB_COOKIE));
      forgetRequestAuth();
      return [first, await getCurrentUserWithImpersonation()];
    });

    expect(before?.user?.name).toBe("Ann");
    expect(after).toEqual({
      user: { id: "u-bob", name: "Bob", role: "user" },
      impersonatedBy: "u-root",
      expiresAt: new Date("2026-12-23T13:00:00.000Z"),
      impersonationReason: "TICKET-42",
    });
    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it("does not share its session with the next request of another user", async () => {
    const ann = await request(() => getCurrentUser(), ANN_COOKIE);
    const bob = await request(() => getCurrentUser(), BOB_COOKIE);

    expect(ann?.id).toBe("u-ann");
    expect(bob?.id).toBe("u-bob");
    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });
});

describe("a request without a session", () => {
  const signedOut = <T>(run: () => Promise<T>) =>
    request(run, "session=unknown");

  it("has no user, no impersonation and no organizations, after one read", async () => {
    const outcome = await signedOut(async () => [
      await getCurrentUser(),
      await getImpersonatedByUserId(),
      await getCurrentUserWithImpersonation(),
      await getSwitchableOrganizationsQuery(),
    ]);

    expect(outcome).toEqual([
      null,
      null,
      {
        user: null,
        impersonatedBy: null,
        expiresAt: null,
        impersonationReason: null,
      },
      [],
    ]);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("makes no membership or organization query for the switcher", async () => {
    await signedOut(getSwitchableOrganizationsQuery);

    expect(mockMemberFindMany).not.toHaveBeenCalled();
    expect(mockOrganizationFindMany).not.toHaveBeenCalled();
  });

  it("is redirected to sign-in by requireUser", async () => {
    await expect(signedOut(requireUser)).rejects.toMatchObject({
      message: "NEXT_REDIRECT",
      args: { href: "/sign-in", locale: "en" },
    });
  });
});
