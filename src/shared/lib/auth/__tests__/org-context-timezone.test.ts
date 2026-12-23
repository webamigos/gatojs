import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockOrganizationFindFirst,
  appConfig,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockOrganizationFindFirst: vi.fn(),
  appConfig: { current: {} as { timezone?: string } },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: {
      findUnique: mockOrganizationFindUnique,
      findFirst: mockOrganizationFindFirst,
    },
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return appConfig.current;
  },
}));

async function loadOrgContext(appTimezone?: string) {
  appConfig.current =
    appTimezone === undefined ? {} : { timezone: appTimezone };
  vi.resetModules();
  return import("../org-context");
}

function signIn(input: {
  userId: string;
  activeOrganizationId: string;
  role?: string;
}) {
  mockGetSession.mockResolvedValue({
    user: { id: input.userId, role: input.role ?? "user" },
    session: { id: "s-1", activeOrganizationId: input.activeOrganizationId },
  });
}

function memberOfOrganizationWithZone(
  role: string,
  organizationTimezone: string | null,
) {
  mockMemberFindFirst.mockResolvedValue({
    role,
    organization: { timezone: organizationTimezone },
  });
  existingOrganizationWithZone("org-1", organizationTimezone);
}

function existingOrganizationWithZone(
  id: string,
  organizationTimezone: string | null,
) {
  const lookup = async (args: { where?: { id?: unknown } }) =>
    args?.where?.id === id
      ? { id, name: "Acme", timezone: organizationTimezone }
      : null;
  mockOrganizationFindUnique.mockImplementation(lookup);
  mockOrganizationFindFirst.mockImplementation(lookup);
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockOrganizationFindFirst.mockReset();
  mockOrganizationFindUnique.mockResolvedValue(null);
  mockOrganizationFindFirst.mockResolvedValue(null);
});

describe("getOrgContext: effective timezone of a member", () => {
  it("an organization without a zone and no app zone gives UTC", async () => {
    const { getOrgContext } = await loadOrgContext();
    signIn({ userId: "u1", activeOrganizationId: "org-1" });
    memberOfOrganizationWithZone("owner", null);

    await expect(getOrgContext()).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
  });

  it("an organization without a zone falls back to the app zone", async () => {
    const { getOrgContext } = await loadOrgContext("Europe/Warsaw");
    signIn({ userId: "u1", activeOrganizationId: "org-1" });
    memberOfOrganizationWithZone("member", null);

    await expect(getOrgContext()).resolves.toMatchObject({
      organizationId: "org-1",
      timezone: "Europe/Warsaw",
    });
  });

  it("the organization's own zone wins over the app zone", async () => {
    const { getOrgContext } = await loadOrgContext("Europe/Warsaw");
    signIn({ userId: "u1", activeOrganizationId: "org-1" });
    memberOfOrganizationWithZone("admin", "America/New_York");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "admin",
      memberRole: "admin",
      timezone: "America/New_York",
      impersonatedBy: null,
    });
  });

  it("the organization's own zone wins when the app has no zone", async () => {
    const { getOrgContext } = await loadOrgContext();
    signIn({ userId: "u1", activeOrganizationId: "org-1" });
    memberOfOrganizationWithZone("member", "Asia/Kathmandu");

    await expect(getOrgContext()).resolves.toMatchObject({
      timezone: "Asia/Kathmandu",
    });
  });

  it("reads the membership and the zone in one query each, both of the active organization", async () => {
    const { getOrgContext } = await loadOrgContext();
    signIn({ userId: "u1", activeOrganizationId: "org-1" });
    memberOfOrganizationWithZone("owner", "Europe/Warsaw");

    await getOrgContext();

    expect(mockMemberFindFirst).toHaveBeenCalledTimes(1);
    expect(mockMemberFindFirst).toHaveBeenCalledWith({
      where: { organizationId: "org-1", userId: "u1" },
      select: { role: true },
    });
    expect(mockOrganizationFindUnique).toHaveBeenCalledTimes(1);
    expect(mockOrganizationFindUnique).toHaveBeenCalledWith({
      where: { id: "org-1" },
      select: { timezone: true },
    });
  });
});

describe("getOrgContext: effective timezone of a superadmin in service mode", () => {
  it("takes the zone of the entered organization", async () => {
    const { getOrgContext } = await loadOrgContext("Europe/Warsaw");
    signIn({
      userId: "sa-1",
      activeOrganizationId: "org-2",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    existingOrganizationWithZone("org-2", "Asia/Tokyo");

    await expect(getOrgContext()).resolves.toEqual({
      userId: "sa-1",
      organizationId: "org-2",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      timezone: "Asia/Tokyo",
      impersonatedBy: null,
    });
  });

  it("falls back to the app zone when the entered organization has none", async () => {
    const { getOrgContext } = await loadOrgContext("Europe/Warsaw");
    signIn({
      userId: "sa-1",
      activeOrganizationId: "org-2",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    existingOrganizationWithZone("org-2", null);

    await expect(getOrgContext()).resolves.toMatchObject({
      serviceMode: true,
      timezone: "Europe/Warsaw",
    });
  });

  it("falls back to UTC when neither the organization nor the app has a zone", async () => {
    const { getOrgContext } = await loadOrgContext();
    signIn({
      userId: "sa-1",
      activeOrganizationId: "org-2",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    existingOrganizationWithZone("org-2", null);

    await expect(getOrgContext()).resolves.toMatchObject({
      serviceMode: true,
      timezone: "UTC",
    });
  });

  it("an entered organization that does not exist still ends in NoOrganizationError", async () => {
    const { getOrgContext, NoOrganizationError } = await loadOrgContext();
    signIn({
      userId: "sa-1",
      activeOrganizationId: "org-gone",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    existingOrganizationWithZone("org-2", "Asia/Tokyo");

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
  });
});

describe("appTimezone", () => {
  it("is UTC when the app config has no zone", async () => {
    const { appTimezone } = await loadOrgContext();

    expect(appTimezone()).toBe("UTC");
  });

  it("is the app config zone when one is set", async () => {
    const { appTimezone } = await loadOrgContext("Europe/Warsaw");

    expect(appTimezone()).toBe("Europe/Warsaw");
  });

  it("does not depend on any session", async () => {
    const { appTimezone } = await loadOrgContext("America/New_York");

    expect(appTimezone()).toBe("America/New_York");
    expect(mockGetSession).not.toHaveBeenCalled();
  });
});
