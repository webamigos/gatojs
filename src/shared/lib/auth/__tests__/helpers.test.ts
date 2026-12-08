import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect, mockLogger } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

import { getAdminUserOrNull } from "../helpers";

function mockUser(role: string | null | undefined) {
  mockGetSession.mockResolvedValue({
    user: { id: "u1", email: "u1@example.com", role },
    session: { activeOrganizationId: "org-1" },
  });
}

describe("getAdminUserOrNull", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
    mockRedirect.mockClear();
    mockLogger.warn.mockClear();
  });

  it("logs one warning with the refused user's id when a non-admin is refused", async () => {
    mockUser("user");

    await getAdminUserOrNull();

    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      "global admin access refused",
      { userId: "u1" },
    );
  });

  it("logs no warning for an admin", async () => {
    mockUser("admin");

    await getAdminUserOrNull();

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("logs no warning when there is no session", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(getAdminUserOrNull()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("globalny admin → zwraca użytkownika", async () => {
    mockUser("admin");

    await expect(getAdminUserOrNull()).resolves.toMatchObject({
      id: "u1",
      role: "admin",
    });
  });

  it("superadmin → zwraca użytkownika", async () => {
    mockUser("superadmin");

    await expect(getAdminUserOrNull()).resolves.toMatchObject({
      id: "u1",
      role: "superadmin",
    });
  });

  it.each([
    ["user"],
    [null],
    [undefined],
    ["Admin"],
    ["owner"],
    ["SuperAdmin"],
    ["root"],
  ])("rola %j → null", async (role) => {
    mockUser(role);

    await expect(getAdminUserOrNull()).resolves.toBeNull();
  });

  it("brak sesji → przekierowanie na /sign-in", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(getAdminUserOrNull()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "pl",
    });
  });
});

describe("getAdminUserOrNull: uncached session read", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
  });

  it("reads the session once with the request headers and the cookie cache disabled", async () => {
    mockUser("admin");

    await getAdminUserOrNull();

    expect(mockGetSession).toHaveBeenCalledTimes(1);
    const [options] = mockGetSession.mock.calls[0] as [
      { headers: Headers; query: unknown },
    ];
    expect(options.query).toEqual({ disableCookieCache: true });
    expect(options.headers.get("cookie")).toBe("session=abc");
    expect(Object.keys(options).sort()).toEqual(["headers", "query"]);
  });

  it("returns the user for a session with role admin", async () => {
    mockUser("admin");

    await expect(getAdminUserOrNull()).resolves.toMatchObject({
      id: "u1",
      role: "admin",
    });
  });

  it("returns null for a session with role user", async () => {
    mockUser("user");

    await expect(getAdminUserOrNull()).resolves.toBeNull();
  });
});
