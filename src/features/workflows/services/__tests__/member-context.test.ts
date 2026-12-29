import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { invoiceConfig } =
    await import("../../__tests__/invoice-access-fixture");
  return { default: invoiceConfig };
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  return { modules: invoiceModules };
});

import { memberContext } from "../member-context";

describe("memberContext", () => {
  it("acts as the member with a built-in role, never in service mode or as an impersonator", () => {
    expect(
      memberContext(
        { organizationId: "o1", timezone: "Europe/Warsaw" },
        { userId: "u1", role: "admin" },
      ),
    ).toEqual({
      userId: "u1",
      organizationId: "o1",
      orgRole: "admin",
      memberRole: "admin",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
  });

  it("takes the base of a custom role as the organization role", () => {
    expect(
      memberContext(
        { organizationId: "o2", timezone: "America/New_York" },
        { userId: "u2", role: "head" },
      ),
    ).toEqual({
      userId: "u2",
      organizationId: "o2",
      orgRole: "member",
      memberRole: "head",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "America/New_York",
    });
  });
});
