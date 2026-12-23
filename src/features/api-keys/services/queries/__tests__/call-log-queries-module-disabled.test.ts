import { beforeEach, describe, expect, it, vi } from "vitest";

const { databaseRead } = vi.hoisted(() => {
  process.env.API_KEY_PEPPER = "unit-test-pepper-".padEnd(48, "x");
  return { databaseRead: vi.fn(async () => []) };
});

vi.mock("@/shared/lib/prisma", () => {
  const model = new Proxy({}, { get: () => databaseRead });
  return { prisma: { apiKey: model, apiCallLog: model } };
});
vi.mock("@/env", () => ({
  env: {
    MULTI_ORG: false,
    CALL_LOG_RETENTION_DAYS: 30,
    API_RATE_LIMIT_PER_MINUTE: 300,
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => ({
    userId: "0190a000-0000-7000-8000-0000000000a1",
    organizationId: "0190a000-0000-7000-8000-0000000000b1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "superadmin",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { default: dashboardModule } =
    await import("@/features/dashboard/module");
  const { default: apiKeysModule } = await import("@/features/api-keys/module");
  return {
    modules: applyGatoConfig([dashboardModule, apiKeysModule], {
      modules: { "api-keys": { enabled: false } },
    }),
  };
});

import {
  getApiKeyActivityQuery,
  listApiKeyCallsQuery,
  listApiKeyUsageQuery,
} from "../call-log-queries";

const KEY_ID = "0190a000-0000-7000-8000-0000000000c1";

describe("the call log queries with api-keys turned off", () => {
  beforeEach(() => {
    databaseRead.mockClear();
  });

  it.each([
    ["listApiKeyUsageQuery", () => listApiKeyUsageQuery()],
    ["getApiKeyActivityQuery", () => getApiKeyActivityQuery(KEY_ID)],
    ["listApiKeyCallsQuery", () => listApiKeyCallsQuery({ apiKeyId: KEY_ID })],
  ] satisfies [string, () => Promise<unknown>][])(
    "%s refuses even a superadmin and reads nothing",
    async (_name, read) => {
      await expect(read()).rejects.toThrow("NEXT_NOT_FOUND");
      expect(databaseRead).not.toHaveBeenCalled();
    },
  );
});
