// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

interface OrganizationRow {
  id: string;
  name: string;
  timezone: string | null;
}

const {
  mockGetOrgContext,
  mockRevalidatePath,
  organizationStore,
  prismaFake,
  delivered,
  failingDatabase,
  intlState,
} = vi.hoisted(() => {
  const organizationStore = { rows: [] as OrganizationRow[] };
  const failingDatabase = { on: false };
  const reads: string[] = [];
  const writes: string[] = [];
  const guard = () => {
    if (failingDatabase.on) {
      throw new Error("database is down");
    }
  };
  const idOf = (args: { where?: Record<string, unknown> }) => {
    const where = args?.where ?? {};
    const keys = Object.keys(where);
    if (keys.length !== 1 || typeof where.id !== "string") {
      throw new Error(
        `unexpected organization filter ${JSON.stringify(where)}`,
      );
    }
    return where.id;
  };
  const project = (
    row: OrganizationRow,
    select: Record<string, unknown> | undefined,
  ) =>
    select === undefined
      ? { ...row }
      : Object.fromEntries(
          Object.keys(select).map((key) => [
            key,
            (row as unknown as Record<string, unknown>)[key],
          ]),
        );
  const find = async (args: {
    where?: Record<string, unknown>;
    select?: Record<string, unknown>;
  }) => {
    guard();
    const id = idOf(args);
    reads.push(id);
    const row = organizationStore.rows.find((candidate) => candidate.id === id);
    return row ? project(row, args.select) : null;
  };
  const findOrThrow = async (args: {
    where?: Record<string, unknown>;
    select?: Record<string, unknown>;
  }) => {
    const row = await find(args);
    if (!row) {
      throw new Error("Record not found");
    }
    return row;
  };
  const update = async (args: {
    where?: Record<string, unknown>;
    data: Partial<OrganizationRow>;
    select?: Record<string, unknown>;
  }) => {
    guard();
    const id = idOf(args);
    writes.push(id);
    const row = organizationStore.rows.find((candidate) => candidate.id === id);
    if (!row) {
      throw new Error("Record to update not found");
    }
    Object.assign(row, args.data);
    return project(row, args.select);
  };
  const organization = {
    findUnique: vi.fn(find),
    findFirst: vi.fn(find),
    findUniqueOrThrow: vi.fn(findOrThrow),
    findFirstOrThrow: vi.fn(findOrThrow),
    update: vi.fn(update),
  };
  const prismaFake: Record<string, unknown> & {
    reads: string[];
    writes: string[];
  } = { organization, reads, writes };
  prismaFake.$transaction = async (
    work: ((tx: unknown) => Promise<unknown>) | Promise<unknown>[],
  ) => (typeof work === "function" ? work(prismaFake) : Promise.all(work));
  return {
    mockGetOrgContext: vi.fn(),
    mockRevalidatePath: vi.fn(),
    organizationStore,
    prismaFake,
    delivered: [] as unknown[],
    failingDatabase,
    intlState: {
      locale: "pl" as "pl" | "en",
      failTranslations: false,
      translationCalls: 0,
    },
  };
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
  return createIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock("@/modules.generated", () => ({ modules: [], moduleSlots: [] }));
vi.mock("@/modules.data.generated", async () => {
  const { default: organizationsModule } =
    await import("@/features/organizations/module");
  return { modules: [organizationsModule] };
});
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "organizations.timezone-changed": {
          id: "probe.timezone-changed",
          run: (event: unknown) => {
            delivered.push(event);
          },
        },
      },
    },
  ],
}));

import { updateOrganizationTimezoneCommand } from "../update-timezone-command";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const OWNER_CONTEXT = {
  userId: "owner-a",
  organizationId: "org-a",
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

const SUPERADMIN_CONTEXT = {
  userId: "sa-1",
  organizationId: "org-a",
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
  timezone: "UTC",
  impersonatedBy: null,
};

const DENIED = {
  success: false,
  code: "organizations.timezone-denied",
  error: "Brak uprawnień do zmiany ustawień organizacji",
};
const INVALID = {
  success: false,
  code: "organizations.timezone-invalid",
  error: "Nieprawidłowa strefa czasowa",
};
const FAILED = {
  success: false,
  code: "organizations.timezone-failed",
  error: "Nie udało się zmienić strefy czasowej",
};
const CONFIRM = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Potwierdź zmianę w trybie serwisowym",
};

function storedZone(id: string): string | null | undefined {
  return organizationStore.rows.find((row) => row.id === id)?.timezone;
}

function seed(zoneA: string | null, zoneB: string | null = null) {
  organizationStore.rows = [
    { id: "org-a", name: "Org A", timezone: zoneA },
    { id: "org-b", name: "Org B", timezone: zoneB },
  ];
}

beforeEach(() => {
  seed(null);
  delivered.length = 0;
  prismaFake.reads.length = 0;
  prismaFake.writes.length = 0;
  failingDatabase.on = false;
  intlState.locale = "pl";
  intlState.failTranslations = false;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(OWNER_CONTEXT);
  mockRevalidatePath.mockReset();
});

describe("updateOrganizationTimezoneCommand: changing the zone", () => {
  it("an owner sets a zone on an organization without one", async () => {
    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(storedZone("org-a")).toBe("Europe/Warsaw");
    expect(storedZone("org-b")).toBeNull();
  });

  it("emits exactly one organizations.timezone-changed with the previous and new zone in the context organization", async () => {
    await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });

    expect(delivered).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.timezone-changed",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "owner-a",
        serviceMode: false,
        impersonatedBy: null,
        payload: { previous: null, timezone: "Europe/Warsaw" },
      },
    ]);
  });

  it("revalidates the organization settings page after a change", async () => {
    await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });

    expect(mockRevalidatePath).toHaveBeenCalledWith("/organization");
  });

  it("switching from one zone to another reports the old one as previous", async () => {
    seed("America/New_York");

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Asia/Tokyo",
    });

    expect(result).toEqual({ success: true, data: { timezone: "Asia/Tokyo" } });
    expect(storedZone("org-a")).toBe("Asia/Tokyo");
    expect(delivered).toEqual([
      expect.objectContaining({
        payload: { previous: "America/New_York", timezone: "Asia/Tokyo" },
      }),
    ]);
  });

  it("clearing the zone stores null and reports the old zone as previous", async () => {
    seed("Europe/Warsaw");

    const result = await updateOrganizationTimezoneCommand({ timezone: null });

    expect(result).toEqual({ success: true, data: { timezone: null } });
    expect(storedZone("org-a")).toBeNull();
    expect(delivered).toEqual([
      expect.objectContaining({
        name: "organizations.timezone-changed",
        payload: { previous: "Europe/Warsaw", timezone: null },
      }),
    ]);
  });

  it("the same zone again succeeds without a write and without an event", async () => {
    seed("Europe/Warsaw");

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(prismaFake.writes).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("null again on an organization without a zone succeeds without a write and without an event", async () => {
    const result = await updateOrganizationTimezoneCommand({ timezone: null });

    expect(result).toEqual({ success: true, data: { timezone: null } });
    expect(prismaFake.writes).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("calling it twice with the same zone emits only once", async () => {
    await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });
    const second = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(second).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(prismaFake.writes).toEqual(["org-a"]);
    expect(delivered).toHaveLength(1);
  });
});

describe("updateOrganizationTimezoneCommand: organization scope", () => {
  it("an organizationId in the input never redirects the read or the write", async () => {
    seed(null, "Europe/Warsaw");

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
      organizationId: "org-b",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(storedZone("org-a")).toBe("Europe/Warsaw");
    expect(storedZone("org-b")).toBe("Europe/Warsaw");
    expect(prismaFake.reads).not.toContain("org-b");
    expect(prismaFake.writes).toEqual(["org-a"]);
  });

  it("a member of organization B changes only B", async () => {
    seed("Asia/Tokyo", null);
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      userId: "owner-b",
      organizationId: "org-b",
    });

    await updateOrganizationTimezoneCommand({ timezone: "America/New_York" });

    expect(storedZone("org-a")).toBe("Asia/Tokyo");
    expect(storedZone("org-b")).toBe("America/New_York");
    expect(delivered).toEqual([
      expect.objectContaining({
        organizationId: "org-b",
        actorUserId: "owner-b",
        payload: { previous: null, timezone: "America/New_York" },
      }),
    ]);
  });
});

describe("updateOrganizationTimezoneCommand: permissions", () => {
  it("an org admin may change the zone", async () => {
    mockGetOrgContext.mockResolvedValue({ ...OWNER_CONTEXT, orgRole: "admin" });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(storedZone("org-a")).toBe("Europe/Warsaw");
  });

  it("a plain member is refused, nothing is written and no event is emitted", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      orgRole: "member",
    });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual(DENIED);
    expect(storedZone("org-a")).toBeNull();
    expect(storedZone("org-b")).toBeNull();
    expect(prismaFake.writes).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it.each(["admin", "superadmin"])(
    "a global %s who is a plain member may change the zone",
    async (userRole) => {
      mockGetOrgContext.mockResolvedValue({
        ...OWNER_CONTEXT,
        orgRole: "member",
        userRole,
      });

      const result = await updateOrganizationTimezoneCommand({
        timezone: "Europe/Warsaw",
      });

      expect(result).toEqual({
        success: true,
        data: { timezone: "Europe/Warsaw" },
      });
    },
  );

  it("without a session the redirect propagates and nothing is written", async () => {
    mockGetOrgContext.mockRejectedValue(
      Object.assign(new Error("NEXT_REDIRECT"), {
        digest: "NEXT_REDIRECT;replace;/sign-in;307;",
      }),
    );

    await expect(
      updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(prismaFake.writes).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("a user without an active organization gets the failure message and nothing is written", async () => {
    const { NoOrganizationError } =
      await import("@/shared/lib/auth/org-context");
    mockGetOrgContext.mockRejectedValue(new NoOrganizationError());

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual(FAILED);
    expect(prismaFake.writes).toEqual([]);
  });
});

describe("updateOrganizationTimezoneCommand: service mode", () => {
  beforeEach(() => {
    mockGetOrgContext.mockResolvedValue(SUPERADMIN_CONTEXT);
  });

  it("without a confirmation it refuses and writes nothing", async () => {
    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual(CONFIRM);
    expect(storedZone("org-a")).toBeNull();
    expect(prismaFake.writes).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("with a confirmation of another organization it refuses", async () => {
    const result = await updateOrganizationTimezoneCommand(
      { timezone: "Europe/Warsaw" },
      { serviceModeConfirmed: true, organizationId: "org-b" },
    );

    expect(result).toEqual(CONFIRM);
    expect(prismaFake.writes).toEqual([]);
  });

  it("with a confirmation of the active organization it changes the zone and the event carries serviceMode true", async () => {
    const result = await updateOrganizationTimezoneCommand(
      { timezone: "Europe/Warsaw" },
      { serviceModeConfirmed: true, organizationId: "org-a" },
    );

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(storedZone("org-a")).toBe("Europe/Warsaw");
    expect(delivered).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.timezone-changed",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "sa-1",
        serviceMode: true,
        impersonatedBy: null,
        payload: { previous: null, timezone: "Europe/Warsaw" },
      },
    ]);
  });

  it("outside service mode a stale confirmation of another organization is refused", async () => {
    mockGetOrgContext.mockResolvedValue(OWNER_CONTEXT);

    const result = await updateOrganizationTimezoneCommand(
      { timezone: "Europe/Warsaw" },
      { serviceModeConfirmed: true, organizationId: "org-b" },
    );

    expect(result).toEqual(CONFIRM);
    expect(prismaFake.writes).toEqual([]);
  });
});

describe("updateOrganizationTimezoneCommand: invalid input", () => {
  it.each([
    ["an unknown zone", { timezone: "Mars/Base" }],
    ["an empty zone", { timezone: "" }],
    ["a missing zone", {}],
    ["a numeric zone", { timezone: 1 }],
    ["no object at all", null],
    ["a string instead of an object", "Europe/Warsaw"],
  ])(
    "%s gets the invalid zone message and writes nothing",
    async (_label, input) => {
      const result = await updateOrganizationTimezoneCommand(input);

      expect(result).toEqual(INVALID);
      expect(prismaFake.writes).toEqual([]);
      expect(delivered).toEqual([]);
    },
  );

  it("an invalid zone from a plain member still writes nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      orgRole: "member",
    });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Mars/Base",
    });

    expect(result).toEqual(INVALID);
    expect(prismaFake.writes).toEqual([]);
  });
});

describe("updateOrganizationTimezoneCommand: failing database", () => {
  it("returns the failure message and emits nothing", async () => {
    failingDatabase.on = true;

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual(FAILED);
    expect(delivered).toEqual([]);
  });
});

describe("updateOrganizationTimezoneCommand: codes and locale", () => {
  it("a member of organization A cannot change the zone of organization B and B stays untouched", async () => {
    seed("Asia/Tokyo", "Europe/Warsaw");
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      orgRole: "member",
    });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "America/New_York",
      organizationId: "org-b",
    });

    expect(result).toEqual(DENIED);
    expect(storedZone("org-a")).toBe("Asia/Tokyo");
    expect(storedZone("org-b")).toBe("Europe/Warsaw");
  });

  it("a plain member in the English locale gets the English denial with the code", async () => {
    intlState.locale = "en";
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      orgRole: "member",
    });

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-denied",
      error: "You do not have permission to change the organization settings",
    });
  });

  it("an unknown zone in the English locale gets the English invalid message with the code", async () => {
    intlState.locale = "en";

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Mars/Base",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-invalid",
      error: "Invalid time zone",
    });
    expect(prismaFake.writes).toEqual([]);
  });

  it("a failing database in the English locale gets the English failure message with the code", async () => {
    intlState.locale = "en";
    failingDatabase.on = true;

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-failed",
      error: "Could not change the time zone",
    });
  });

  it("service mode without a confirmation in the English locale gets the English core message", async () => {
    intlState.locale = "en";
    mockGetOrgContext.mockResolvedValue(SUPERADMIN_CONTEXT);

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(prismaFake.writes).toEqual([]);
  });

  it("when translations are unavailable the result still carries the code as its text", async () => {
    intlState.failTranslations = true;

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Mars/Base",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-invalid",
      error: "organizations.timezone-invalid",
    });
  });
});
