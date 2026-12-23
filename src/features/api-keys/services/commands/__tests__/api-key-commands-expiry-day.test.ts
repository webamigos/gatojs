import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const KEY_ID = "0b7f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4";

const { PEPPER, mockPrisma, mockGetOrgContext, mockTrackAudit } = vi.hoisted(
  () => {
    process.env.TZ = "Asia/Tokyo";
    const PEPPER = "unit-test-pepper-".padEnd(48, "x");
    process.env.API_KEY_PEPPER = PEPPER;
    return {
      PEPPER,
      mockPrisma: {
        apiKey: { count: vi.fn(), create: vi.fn() },
        $transaction: vi.fn(),
        $executeRaw: vi.fn(),
      },
      mockGetOrgContext: vi.fn(),
      mockTrackAudit: vi.fn(),
    };
  },
);

vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, API_KEY_PEPPER: PEPPER },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/server-registry.generated", async () => {
  const { modules } = await import("@/modules.data.generated");
  const { events } = await import("@/features/api-keys/events");
  return {
    modules,
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [{ module: "api-keys", value: events }],
    moduleSubscribers: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
  };
});

import { createApiKeyCommand } from "../api-key-commands";

function contextIn(timezone: string) {
  return {
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone,
    impersonatedBy: null,
  };
}

const validInput = {
  name: "Integracja CRM",
  scopes: ["organization:read"],
  expiresInDays: null,
};

function createdExpiresAt(): unknown {
  const call = mockPrisma.apiKey.create.mock.calls[0]?.[0] as {
    data: { expiresAt: unknown };
  };
  return call.data.expiresAt;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mockPrisma.$transaction.mockImplementation(async (callback: unknown) =>
    typeof callback === "function" ? callback(mockPrisma) : callback,
  );
  mockPrisma.$executeRaw.mockResolvedValue(0);
  mockPrisma.apiKey.count.mockResolvedValue(0);
  mockPrisma.apiKey.create.mockResolvedValue({ id: KEY_ID });
  mockTrackAudit.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("createApiKeyCommand expiry day", () => {
  it("a day chosen as 2026-12-01 in Europe/Warsaw expires at 2026-12-01T23:00:00.000Z", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2026-12-01",
    });

    expect(result.success).toBe(true);
    expect(createdExpiresAt()).toEqual(new Date("2026-12-01T23:00:00.000Z"));
  });

  it("the same day chosen in America/New_York expires at 2026-12-02T05:00:00.000Z", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("America/New_York"));

    await createApiKeyCommand({ ...validInput, expiresOn: "2026-12-01" });

    expect(createdExpiresAt()).toEqual(new Date("2026-12-02T05:00:00.000Z"));
  });

  it("an organization on UTC gets the day end at 2026-12-02T00:00:00.000Z, not the server zone", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("UTC"));

    await createApiKeyCommand({ ...validInput, expiresOn: "2026-12-01" });

    expect(createdExpiresAt()).toEqual(new Date("2026-12-02T00:00:00.000Z"));
  });

  it("rejects an impossible calendar day without writing", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2026-02-30",
    });

    expect(result.success).toBe(false);
    expect(mockPrisma.apiKey.create).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("rejects a malformed day string without writing", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "01.12.2026",
    });

    expect(result.success).toBe(false);
    expect(mockPrisma.apiKey.create).not.toHaveBeenCalled();
  });

  it("without a chosen day and with no preset the key never expires", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    await createApiKeyCommand(validInput);

    expect(createdExpiresAt()).toBeNull();
  });

  it("a key with neither expiresInDays nor expiresOn is created and never expires", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      name: "Integracja CRM",
      scopes: ["organization:read"],
    });

    expect(result.success).toBe(true);
    expect(createdExpiresAt()).toBeNull();
  });
});

describe("createApiKeyCommand expiry day range", () => {
  it("accepts today, 2026-03-01 in Europe/Warsaw, ending at 2026-03-01T23:00:00.000Z", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2026-03-01",
    });

    expect(result.success).toBe(true);
    expect(createdExpiresAt()).toEqual(new Date("2026-03-01T23:00:00.000Z"));
  });

  it("accepts the last allowed day, 2031-03-01 in Europe/Warsaw, ending at 2031-03-01T23:00:00.000Z", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2031-03-01",
    });

    expect(result.success).toBe(true);
    expect(createdExpiresAt()).toEqual(new Date("2031-03-01T23:00:00.000Z"));
  });

  it.each(["2026-02-28", "2031-03-02", "2032-03-01", "9999-12-31"])(
    "refuses %s with api-keys.expiry-out-of-range before any write or audit",
    async (expiresOn) => {
      mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

      const result = await createApiKeyCommand({ ...validInput, expiresOn });

      expect(result).toMatchObject({
        success: false,
        code: "api-keys.expiry-out-of-range",
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockPrisma.apiKey.create).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );

  it("a New York organization may pick its own today while the server is already on the next day", async () => {
    vi.setSystemTime(new Date("2026-03-01T20:00:00.000Z"));
    mockGetOrgContext.mockResolvedValue(contextIn("America/New_York"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2026-03-01",
    });

    expect(result.success).toBe(true);
    expect(createdExpiresAt()).toEqual(new Date("2026-03-02T05:00:00.000Z"));
  });

  it("a Tokyo organization is refused the day that is still today in UTC", async () => {
    vi.setSystemTime(new Date("2026-03-01T23:30:00.000Z"));
    mockGetOrgContext.mockResolvedValue(contextIn("Asia/Tokyo"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2026-03-01",
    });

    expect(result).toMatchObject({
      success: false,
      code: "api-keys.expiry-out-of-range",
    });
    expect(mockPrisma.apiKey.create).not.toHaveBeenCalled();
  });

  it("a New York organization is refused the day after its last allowed day even though the server is a day ahead", async () => {
    vi.setSystemTime(new Date("2026-03-01T20:00:00.000Z"));
    mockGetOrgContext.mockResolvedValue(contextIn("America/New_York"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresOn: "2031-03-02",
    });

    expect(result).toMatchObject({
      success: false,
      code: "api-keys.expiry-out-of-range",
    });
    expect(mockPrisma.apiKey.create).not.toHaveBeenCalled();
  });

  it("a 365-day preset is still accepted", async () => {
    mockGetOrgContext.mockResolvedValue(contextIn("Europe/Warsaw"));

    const result = await createApiKeyCommand({
      ...validInput,
      expiresInDays: 365,
    });

    expect(result.success).toBe(true);
    expect(mockPrisma.apiKey.create).toHaveBeenCalledTimes(1);
  });
});
