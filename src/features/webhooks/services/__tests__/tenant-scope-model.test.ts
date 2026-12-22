import { describe, expect, it, vi } from "vitest";
import { isTenantScoped } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";

describe.each([
  "WebhookEndpoint",
  "WebhookEvent",
  "WebhookDelivery",
  "WebhookAttempt",
])("%s under the organization guard", (model) => {
  it("is tenant scoped", () => {
    expect(isTenantScoped(model)).toBe(true);
  });

  it.each(["findMany", "updateMany", "deleteMany"])(
    "%s without an organization filter never reaches the database",
    async (operation) => {
      const query = vi.fn(async () => []);

      await expect(
        guardTenantQuery({ model, operation, args: {}, query }),
      ).rejects.toMatchObject({ name: "TenantScopeError", model, operation });
      expect(query).not.toHaveBeenCalled();
    },
  );
});
