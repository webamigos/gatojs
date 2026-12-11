import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enabled: { value: true },
  session: {
    value: null as null | {
      user: { id: string; role: string };
      session: { activeOrganizationId: string | null };
    },
  },
  member: { value: null as null | { role: string } },
  getSession: vi.fn(),
  memberFindFirst: vi.fn(),
  organizationFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  userFindFirst: vi.fn(),
  userFindMany: vi.fn(),
  userCount: vi.fn(),
  queryRaw: vi.fn(),
  queryRawUnsafe: vi.fn(),
}));

vi.mock("../enabled", () => ({
  isDevtoolsEnabled: () => mocks.enabled.value,
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      new Headers({ referer: "http://localhost:3000/pl/admin/users" }),
  ),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mocks.memberFindFirst },
    organization: { findUnique: mocks.organizationFindUnique },
    user: {
      findUnique: mocks.userFindUnique,
      findFirst: mocks.userFindFirst,
      findMany: mocks.userFindMany,
      count: mocks.userCount,
    },
    $queryRaw: mocks.queryRaw,
    $queryRawUnsafe: mocks.queryRawUnsafe,
  },
}));

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { devtoolsGuardState } from "../guard-state";

const SERVICE_MODE_ERROR = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "core.service-mode-confirmation-required",
};

function userQueryCount(): number {
  return (
    mocks.userFindUnique.mock.calls.length +
    mocks.userFindFirst.mock.calls.length +
    mocks.userFindMany.mock.calls.length +
    mocks.userCount.mock.calls.length +
    mocks.queryRaw.mock.calls.length +
    mocks.queryRawUnsafe.mock.calls.length
  );
}

function signInAsMember(): void {
  mocks.session.value = {
    user: { id: "user-1", role: "admin" },
    session: { activeOrganizationId: "org-1" },
  };
  mocks.member.value = { role: "owner" };
}

function signInAsSuperadminOutsideTheOrganization(): void {
  mocks.session.value = {
    user: { id: "root-1", role: "superadmin" },
    session: { activeOrganizationId: "org-1" },
  };
  mocks.member.value = null;
}

beforeEach(() => {
  mocks.enabled.value = true;
  mocks.session.value = null;
  mocks.member.value = null;
  mocks.getSession.mockImplementation(async () => mocks.session.value);
  mocks.memberFindFirst.mockImplementation(async () =>
    mocks.member.value === null
      ? null
      : { role: mocks.member.value.role, organization: { timezone: null } },
  );
  mocks.organizationFindUnique.mockResolvedValue({ timezone: null });
  mocks.userFindUnique.mockResolvedValue(null);
  mocks.userFindFirst.mockResolvedValue(null);
  mocks.userFindMany.mockResolvedValue([]);
  mocks.userCount.mockResolvedValue(0);
  mocks.queryRaw.mockResolvedValue([]);
  mocks.queryRawUnsafe.mockResolvedValue([]);
});

describe("devtoolsGuardState guards", () => {
  it("is not found when the dev console is disabled, before the session is read", async () => {
    mocks.enabled.value = false;
    signInAsMember();

    await expect(devtoolsGuardState()).rejects.toThrow("NEXT_NOT_FOUND");

    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.memberFindFirst).not.toHaveBeenCalled();
    expect(userQueryCount()).toBe(0);
  });

  it("redirects to sign-in without a session and queries no user", async () => {
    await expect(devtoolsGuardState()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/sign-in"),
    });

    expect(userQueryCount()).toBe(0);
  });

  it("throws NoOrganizationError when the session has no active organization", async () => {
    mocks.session.value = {
      user: { id: "user-1", role: "admin" },
      session: { activeOrganizationId: null },
    };

    await expect(devtoolsGuardState()).rejects.toBeInstanceOf(
      NoOrganizationError,
    );

    expect(userQueryCount()).toBe(0);
  });

  it("throws NoOrganizationError for a regular user who is not a member of the active organization", async () => {
    mocks.session.value = {
      user: { id: "user-1", role: "admin" },
      session: { activeOrganizationId: "org-1" },
    };
    mocks.member.value = null;

    await expect(devtoolsGuardState()).rejects.toBeInstanceOf(
      NoOrganizationError,
    );

    expect(userQueryCount()).toBe(0);
  });

  it("refuses service mode without a confirmation and runs no user query", async () => {
    signInAsSuperadminOutsideTheOrganization();

    const result = await devtoolsGuardState();

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(userQueryCount()).toBe(0);
  });

  it("refuses service mode with a confirmation for another organization", async () => {
    signInAsSuperadminOutsideTheOrganization();

    const result = await devtoolsGuardState({
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(userQueryCount()).toBe(0);
  });

  it.each([
    ["a string", "yes"],
    ["null", null],
    [
      "a flag that is not true",
      { serviceModeConfirmed: "true", organizationId: "org-1" },
    ],
    ["a missing organization", { serviceModeConfirmed: true }],
  ])(
    "refuses service mode with %s as the confirmation",
    async (_name, confirmation) => {
      signInAsSuperadminOutsideTheOrganization();

      const result = await devtoolsGuardState(confirmation);

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expect(userQueryCount()).toBe(0);
    },
  );

  it("refuses a member whose confirmation names another organization (stale tab)", async () => {
    signInAsMember();

    const result = await devtoolsGuardState({
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expect(userQueryCount()).toBe(0);
  });
});

describe("devtoolsGuardState dependency failure", () => {
  it("returns the guard-state-failed code when the user read rejects with an uncoded error", async () => {
    signInAsMember();
    mocks.userFindUnique.mockRejectedValue(new Error("connection lost"));
    mocks.userFindFirst.mockRejectedValue(new Error("connection lost"));
    mocks.userFindMany.mockRejectedValue(new Error("connection lost"));
    mocks.queryRaw.mockRejectedValue(new Error("connection lost"));

    const result = await devtoolsGuardState();

    expect(result).toEqual({
      success: false,
      code: "devtools.guard-state-failed",
      error: "devtools.guard-state-failed",
    });
  });
});
