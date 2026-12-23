import { describe, expect, it, vi } from "vitest";
import { isTenantScoped } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";

describe("ApiCallLog under the organization guard", () => {
  it("is tenant scoped", () => {
    expect(isTenantScoped("ApiCallLog")).toBe(true);
  });

  it.each(["findMany", "groupBy", "deleteMany"])(
    "%s without an organization filter never reaches the database",
    async (operation) => {
      const query = vi.fn(async () => []);

      await expect(
        guardTenantQuery({ model: "ApiCallLog", operation, args: {}, query }),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "ApiCallLog",
        operation,
      });
      expect(query).not.toHaveBeenCalled();
    },
  );
});
