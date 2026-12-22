// @vitest-environment node
import { PrismaPg } from "@prisma/adapter-pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { runInRequestOrganization } from "../request-organization";
import { tenantScopeExtension } from "../tenant-scope-extension";
import { clearSharedStores } from "./shared-stores.fixture";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "warn" } },
}));

function clientWithoutDatabase(errorFormat: "colorless" | "minimal") {
  const adapter = new PrismaPg({
    connectionString: "postgresql://nobody:nothing@127.0.0.1:1/none",
  });
  return new PrismaClient({ adapter, errorFormat })
    .$extends(tenantScopeExtension)
    .$extends({
      query: {
        $allModels: {
          async $allOperations() {
            return [];
          },
        },
        async $queryRaw() {
          return [];
        },
      },
    });
}

beforeEach(() => {
  clearSharedStores();
  mockLogger.warn.mockReset();
});

afterEach(clearSharedStores);

describe("the call site in the warning of a real Prisma client", () => {
  it("names the file of the query when Prisma records call sites", async () => {
    const client = clientWithoutDatabase("colorless");

    await expect(
      runInRequestOrganization({ organizationId: "org-a" }, () =>
        client.member.findMany({ where: { userId: "u-1" } }),
      ),
    ).resolves.toEqual([]);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        "[TENANT] Query outside the organization of the request",
        {
          code: "TENANT_GUARD_WARNING",
          model: "Member",
          operation: "findMany",
          rule: "outside-request-organization",
          callSite: expect.stringMatching(
            /\/request-guard-call-site\.test\.ts:\d+$/,
          ),
        },
      ],
    ]);
  });

  it("is null for raw SQL, whose recorded location is inside Node", async () => {
    const client = clientWithoutDatabase("colorless");

    await expect(
      runInRequestOrganization(
        { organizationId: "org-a" },
        () => client.$queryRaw`SELECT 1`,
      ),
    ).resolves.toEqual([]);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        "[TENANT] Query outside the organization of the request",
        {
          code: "TENANT_GUARD_WARNING",
          model: "$raw",
          operation: "$queryRaw",
          rule: "raw-query-in-request",
          callSite: null,
        },
      ],
    ]);
  });

  it("is null with the error format of production", async () => {
    const client = clientWithoutDatabase("minimal");

    await expect(
      runInRequestOrganization({ organizationId: "org-a" }, () =>
        client.member.findMany({ where: { userId: "u-1" } }),
      ),
    ).resolves.toEqual([]);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        "[TENANT] Query outside the organization of the request",
        {
          code: "TENANT_GUARD_WARNING",
          model: "Member",
          operation: "findMany",
          rule: "outside-request-organization",
          callSite: null,
        },
      ],
    ]);
  });
});
