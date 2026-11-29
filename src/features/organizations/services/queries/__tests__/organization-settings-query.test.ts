// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, organizationStore, prismaFake, appConfig } =
  vi.hoisted(() => {
    const organizationStore = {
      rows: [] as Array<{ id: string; name: string; timezone: string | null }>,
    };
    const find = async (args: {
      where?: Record<string, unknown>;
      select?: Record<string, unknown>;
    }) => {
      const where = args?.where ?? {};
      if (Object.keys(where).length !== 1 || typeof where.id !== "string") {
        throw new Error(
          `unexpected organization filter ${JSON.stringify(where)}`,
        );
      }
      const row = organizationStore.rows.find(
        (candidate) => candidate.id === where.id,
      );
      if (!row) {
        throw new Error("Record not found");
      }
      return { ...row };
    };
    return {
      mockGetOrgContext: vi.fn(),
      organizationStore,
      prismaFake: {
        organization: {
          findUniqueOrThrow: vi.fn(find),
          findFirstOrThrow: vi.fn(find),
          findUnique: vi.fn(find),
          findFirst: vi.fn(find),
        },
      },
      appConfig: { current: {} as { timezone?: string } },
    };
  });

vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return appConfig.current;
  },
}));

import { getOrganizationSettingsQuery } from "../organization-settings-query";

const CONTEXT_A = {
  userId: "owner-a",
  organizationId: "org-a",
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "America/New_York",
};

beforeEach(() => {
  appConfig.current = { timezone: "Europe/Warsaw" };
  organizationStore.rows = [
    { id: "org-a", name: "Org A", timezone: "America/New_York" },
    { id: "org-b", name: "Org B", timezone: "Asia/Tokyo" },
  ];
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(CONTEXT_A);
  for (const read of Object.values(prismaFake.organization)) {
    read.mockClear();
  }
});

describe("getOrganizationSettingsQuery", () => {
  it("returns the stored, effective and app zone of the context organization", async () => {
    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: "org-a",
      timezone: "America/New_York",
      effectiveTimezone: "America/New_York",
      appTimezone: "Europe/Warsaw",
    });
  });

  it("an organization without a zone shows null as stored and the app zone as effective", async () => {
    organizationStore.rows[0].timezone = null;
    mockGetOrgContext.mockResolvedValue({
      ...CONTEXT_A,
      timezone: "Europe/Warsaw",
    });

    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: "org-a",
      timezone: null,
      effectiveTimezone: "Europe/Warsaw",
      appTimezone: "Europe/Warsaw",
    });
  });

  it("with no app zone the app default is UTC", async () => {
    appConfig.current = {};
    organizationStore.rows[0].timezone = null;
    mockGetOrgContext.mockResolvedValue({ ...CONTEXT_A, timezone: "UTC" });

    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: "org-a",
      timezone: null,
      effectiveTimezone: "UTC",
      appTimezone: "UTC",
    });
  });

  it("organization B's context reads B's zone, never A's", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...CONTEXT_A,
      userId: "owner-b",
      organizationId: "org-b",
      timezone: "Asia/Tokyo",
    });

    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: "org-b",
      timezone: "Asia/Tokyo",
      effectiveTimezone: "Asia/Tokyo",
      appTimezone: "Europe/Warsaw",
    });
  });

  it("without an organization context it rejects before reading the database", async () => {
    const { NoOrganizationError } =
      await import("@/shared/lib/auth/org-context");
    mockGetOrgContext.mockRejectedValue(new NoOrganizationError());

    await expect(getOrganizationSettingsQuery()).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
    for (const read of Object.values(prismaFake.organization)) {
      expect(read).not.toHaveBeenCalled();
    }
  });
});
