// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect, prismaReads } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  prismaReads: [] as string[],
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=request-u-1" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: {
      findFirst: async () => {
        prismaReads.push("member");
        return null;
      },
    },
    organization: {
      findUnique: async () => {
        prismaReads.push("organization");
        return null;
      },
    },
  },
}));

import { DomainError } from "@/shared/utils/error-handling";
import { getSelfContext } from "../self-context";

function storedSession(
  user: { id: string; role?: string | null },
  session: Record<string, unknown> = { activeOrganizationId: null },
) {
  return { user, session };
}

async function rejection(): Promise<unknown> {
  try {
    await getSelfContext();
  } catch (error) {
    return error;
  }
  throw new Error("expected getSelfContext to reject");
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockRedirect.mockClear();
  prismaReads.length = 0;
});

describe("getSelfContext", () => {
  it("returns only the self fields for a user without an active organization", async () => {
    mockGetSession.mockResolvedValue(
      storedSession({ id: "u-1", role: "user" }),
    );

    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: "u-1",
      userRole: "user",
      impersonatedBy: null,
    });
    expect(prismaReads).toEqual([]);
  });

  it("carries no organization and no service mode for a superadmin who entered an organization", async () => {
    mockGetSession.mockResolvedValue(
      storedSession(
        { id: "sa-1", role: "superadmin" },
        { activeOrganizationId: "org-B", impersonatedBy: null },
      ),
    );

    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: "sa-1",
      userRole: "superadmin",
      impersonatedBy: null,
    });
    expect(prismaReads).toEqual([]);
  });

  it("names the target as the user and the actor as the impersonator", async () => {
    mockGetSession.mockResolvedValue(
      storedSession(
        { id: "u-1", role: "user" },
        { activeOrganizationId: "org-1", impersonatedBy: "a-1" },
      ),
    );

    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: "u-1",
      userRole: "user",
      impersonatedBy: "a-1",
    });
  });

  it.each([["owner"], ["root"], [""], [null], [undefined]])(
    "treats the unknown global role %j as user",
    async (role) => {
      mockGetSession.mockResolvedValue(storedSession({ id: "u-1", role }));

      await expect(getSelfContext()).resolves.toHaveProperty(
        "userRole",
        "user",
      );
    },
  );

  it("reads the authoritative session, not the one in the cookie cache", async () => {
    mockGetSession.mockImplementation(
      async (args: { query?: { disableCookieCache?: boolean } }) =>
        args.query?.disableCookieCache === true
          ? storedSession({ id: "u-1", role: "user" })
          : storedSession(
              { id: "u-cached", role: "admin" },
              { activeOrganizationId: null, impersonatedBy: "a-cached" },
            ),
    );

    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: "u-1",
      userRole: "user",
      impersonatedBy: null,
    });
  });

  it("sends the headers of the request to the session read", async () => {
    mockGetSession.mockImplementation(
      async ({ headers }: { headers: Headers }) =>
        headers.get("cookie") === "session=request-u-1"
          ? storedSession({ id: "u-1", role: "user" })
          : null,
    );

    await expect(getSelfContext()).resolves.toHaveProperty("userId", "u-1");
  });

  it("a revoked session with a warm cookie cache is refused with core.session-expired", async () => {
    mockGetSession.mockImplementation(
      async (args: { query?: { disableCookieCache?: boolean } }) =>
        args.query?.disableCookieCache === true
          ? null
          : storedSession({ id: "u-1", role: "user" }),
    );

    expect(await rejection()).toMatchObject({ code: "core.session-expired" });
  });

  it("no session throws the coded domain error instead of redirecting", async () => {
    mockGetSession.mockResolvedValue(null);

    const error = await rejection();

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: "core.session-expired" });
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("a failing session read is not reported as an expired session", async () => {
    const outage = new Error("database unavailable");
    mockGetSession.mockRejectedValue(outage);

    expect(await rejection()).toBe(outage);
  });

  it("a second call after sign-out does not reuse the first context", async () => {
    mockGetSession.mockResolvedValueOnce(
      storedSession({ id: "u-1", role: "user" }),
    );
    mockGetSession.mockResolvedValueOnce(null);

    await expect(getSelfContext()).resolves.toHaveProperty("userId", "u-1");
    expect(await rejection()).toMatchObject({ code: "core.session-expired" });
  });
});
