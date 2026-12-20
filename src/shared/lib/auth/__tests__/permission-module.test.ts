// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: (await import("./member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("./member-role-fixture")).F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } = await import("./member-role-fixture");
  return {
    modules: applyGatoConfig(
      [
        ...fixtureModules,
        {
          key: "billing",
          nav: [],
          routePrefixes: ["/billing"],
          permissions: {
            "invoices.issue": {
              defaultRoles: ["owner"],
              labelKey: "permission-issue",
            },
          },
        },
      ],
      F,
    ),
  };
});
vi.mock("@/modules.client.generated", async () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: (await import("@/modules.data.generated")).modules,
}));

import { permissionModule } from "../permissions";

const DECLARED = new Set([
  "organizations.manage-settings",
  "uploads.delete-others",
  "reports.view",
  "invoices.issue",
]);

describe("permissionModule", () => {
  it("returns the uploads module for uploads.delete-others", () => {
    expect(permissionModule("uploads.delete-others")?.key).toBe("uploads");
  });

  it("returns the organizations module for organizations.manage-settings", () => {
    expect(permissionModule("organizations.manage-settings")?.key).toBe(
      "organizations",
    );
  });

  it("returns the reports module for reports.view", () => {
    expect(permissionModule("reports.view")?.key).toBe("reports");
  });

  it("returns the module that declares the key even when the key prefix names no module", () => {
    expect(permissionModule("invoices.issue")?.key).toBe("billing");
  });

  it("returns the whole module definition with its route prefixes", () => {
    expect(permissionModule("uploads.delete-others")).toMatchObject({
      key: "uploads",
      routePrefixes: ["/files"],
    });
  });

  it("returns null for a key with a module prefix that the module does not declare", () => {
    expect(permissionModule("uploads.nope")).toBeNull();
  });

  it("returns null for a key that no module declares", () => {
    expect(permissionModule("invoices.nope")).toBeNull();
  });

  it("returns null for a bare module key", () => {
    expect(permissionModule("uploads")).toBeNull();
  });

  it("returns null for a billing key prefixed with the billing module key", () => {
    expect(permissionModule("billing.issue")).toBeNull();
  });

  it("returns null for the empty key", () => {
    expect(permissionModule("")).toBeNull();
  });

  it("returns null for an inherited object property name", () => {
    expect(permissionModule("toString")).toBeNull();
    expect(permissionModule("__proto__")).toBeNull();
  });

  test.prop([fc.string().filter((key) => !DECLARED.has(key))])(
    "returns null for any key no module declares",
    (key) => {
      expect(permissionModule(key)).toBeNull();
    },
  );
});
