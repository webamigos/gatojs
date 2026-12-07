// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, organizationStore, prismaFake } = vi.hoisted(() => {
  const organizationStore = {
    rows: [] as Array<{ id: string; timezone: string | null }>,
  };
  const rowOf = (args: { where?: { id?: unknown } }) =>
    organizationStore.rows.find((row) => row.id === args?.where?.id) ?? null;
  const findOrThrow = async (args: { where?: { id?: unknown } }) => {
    const row = rowOf(args);
    if (!row) {
      throw new Error("Record not found");
    }
    return { ...row };
  };
  const organization = {
    findUnique: vi.fn(async (args: { where?: { id?: unknown } }) =>
      rowOf(args),
    ),
    findFirst: vi.fn(async (args: { where?: { id?: unknown } }) => rowOf(args)),
    findUniqueOrThrow: vi.fn(findOrThrow),
    findFirstOrThrow: vi.fn(findOrThrow),
    update: vi.fn(
      async (args: {
        where: { id?: unknown };
        data: { timezone?: string | null };
      }) => {
        const row = rowOf(args);
        if (!row) {
          throw new Error("Record to update not found");
        }
        Object.assign(row, args.data);
        return { ...row };
      },
    ),
  };
  const prismaFake: Record<string, unknown> = { organization };
  prismaFake.$transaction = async (
    work: ((tx: unknown) => Promise<unknown>) | Promise<unknown>[],
  ) => (typeof work === "function" ? work(prismaFake) : Promise.all(work));
  return { mockGetOrgContext: vi.fn(), organizationStore, prismaFake };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "pl",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules.generated", () => ({ modules: [], moduleSlots: [] }));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { default: organizationsModule } =
    await import("@/features/organizations/module");
  return {
    modules: applyGatoConfig([organizationsModule], {
      modules: {
        organizations: {
          permissions: { "organizations.manage-settings": ["owner"] },
        },
      },
    }),
  };
});
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { updateOrganizationTimezoneCommand } from "../update-timezone-command";

const CONTEXT = {
  userId: "user-1",
  organizationId: "org-a",
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
};

beforeEach(() => {
  organizationStore.rows = [{ id: "org-a", timezone: null }];
  mockGetOrgContext.mockReset();
});

describe("updateOrganizationTimezoneCommand with organizations.manage-settings overridden to owner", () => {
  it("refuses an org admin and keeps the stored zone", async () => {
    mockGetOrgContext.mockResolvedValue({ ...CONTEXT, orgRole: "admin" });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-denied",
      error: "Brak uprawnień do zmiany ustawień organizacji",
    });
    expect(organizationStore.rows).toEqual([{ id: "org-a", timezone: null }]);
  });

  it("still lets the owner change the zone", async () => {
    mockGetOrgContext.mockResolvedValue(CONTEXT);

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(organizationStore.rows).toEqual([
      { id: "org-a", timezone: "Europe/Warsaw" },
    ]);
  });
});
