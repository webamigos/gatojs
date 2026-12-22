// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { Prisma } from "@/generated/prisma/client";
import { TenantScopeError, isTenantScoped } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";

describe("AuditLog pod guardem organizacji", () => {
  it("model AuditLog jest objęty guardem", () => {
    expect(isTenantScoped("AuditLog")).toBe(true);
  });

  it("does not scope AccountAuditLog, which has no organization", async () => {
    const query = vi.fn(async () => []);

    expect(Prisma.ModelName).toHaveProperty(
      "AccountAuditLog",
      "AccountAuditLog",
    );
    expect(isTenantScoped("AccountAuditLog")).toBe(false);
    await expect(
      guardTenantQuery({
        model: "AccountAuditLog",
        operation: "findMany",
        args: {},
        query,
      }),
    ).resolves.toEqual([]);
  });

  it("domyślny guard odrzuca AuditLog.count bez filtra i nie woła bazy", async () => {
    const query = vi.fn(async () => 0);

    await expect(
      guardTenantQuery({
        model: "AuditLog",
        operation: "count",
        args: {},
        query,
      }),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });
});
