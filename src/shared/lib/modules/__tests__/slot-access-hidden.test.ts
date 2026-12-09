import type { ComponentType } from "react";
import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import type { OrgRole } from "@/shared/lib/auth/roles";
import type { ModuleDef } from "../define-module";
import type { RegisteredContribution } from "../slots";

vi.mock("@/modules.client.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    {
      key: "users",
      nav: [],
      routePrefixes: ["/users"],
      adminOnly: true,
      multiOrgRoles: ["owner", "admin"],
    },
    { key: "pages", nav: [], routePrefixes: ["/pages"], public: true },
  ];
  return {
    authClientPlugins: [],
    clientModules: modules,
    clientModuleSlots: [],
    gatoBranding: {},
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { hiddenContributions, visibleContributions } from "../slot-access";

const Card: ComponentType<{ organizationId: string }> = () => null;
const loader = () => Promise.resolve({ default: Card });

function registered(
  module: string,
  id: string,
  slot = "dashboard.sections",
  roles?: readonly OrgRole[],
): RegisteredContribution {
  return {
    slot,
    id,
    priority: 10,
    roles,
    component: loader,
    module,
    kind: "server",
  } as RegisteredContribution;
}

function viewer(overrides: Partial<AccessContext> = {}): AccessContext {
  return { userRole: "user", orgRole: "member", multiOrg: false, ...overrides };
}

function summary(
  list: ReturnType<typeof hiddenContributions>,
): { id: string; reason: string }[] {
  return list.map((item) => ({
    id: item.contribution.id,
    reason: item.reason,
  }));
}

describe("hiddenContributions", () => {
  it("reports a contribution of an unregistered module as module-disabled, even for a superadmin", () => {
    const result = hiddenContributions(
      [registered("invoices", "invoices.unpaid-card")],
      "dashboard.sections",
      viewer({ userRole: "superadmin", orgRole: null }),
    );
    expect(summary(result)).toEqual([
      { id: "invoices.unpaid-card", reason: "module-disabled" },
    ]);
  });

  it("reports a contribution of a module the viewer cannot access as not-visible", () => {
    const result = hiddenContributions(
      [registered("users", "users.card")],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "users.card", reason: "not-visible" },
    ]);
  });

  it("reports a contribution whose roles exclude the viewer as roles", () => {
    const result = hiddenContributions(
      [
        registered("dashboard", "dashboard.owner-card", "dashboard.sections", [
          "owner",
        ]),
      ],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "dashboard.owner-card", reason: "roles" },
    ]);
  });

  it("reports a roles contribution of a public module for an anonymous viewer as roles", () => {
    const result = hiddenContributions(
      [registered("pages", "pages.banner", "dashboard.sections", ["owner"])],
      "dashboard.sections",
      anonymous(),
    );
    expect(summary(result)).toEqual([{ id: "pages.banner", reason: "roles" }]);
  });

  it("prefers module-disabled over roles", () => {
    const result = hiddenContributions(
      [
        registered("invoices", "invoices.card", "dashboard.sections", [
          "owner",
        ]),
      ],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "invoices.card", reason: "module-disabled" },
    ]);
  });

  it("prefers not-visible over roles", () => {
    const result = hiddenContributions(
      [registered("users", "users.card", "dashboard.sections", ["owner"])],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "users.card", reason: "not-visible" },
    ]);
  });

  it("returns nothing for a global admin viewing a roles contribution", () => {
    const result = hiddenContributions(
      [
        registered("dashboard", "dashboard.owner-card", "dashboard.sections", [
          "owner",
        ]),
      ],
      "dashboard.sections",
      viewer({ userRole: "admin", orgRole: null }),
    );
    expect(result).toEqual([]);
  });

  it("returns nothing when every contribution of the slot is visible", () => {
    const result = hiddenContributions(
      [registered("dashboard", "dashboard.a"), registered("pages", "pages.b")],
      "dashboard.sections",
      viewer(),
    );
    expect(result).toEqual([]);
  });

  it("ignores contributions of other slots", () => {
    const result = hiddenContributions(
      [
        registered("users", "users.header", "app.header.actions"),
        registered("users", "users.card"),
      ],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "users.card", reason: "not-visible" },
    ]);
  });

  it("returns an empty list for an empty registry", () => {
    expect(hiddenContributions([], "dashboard.sections", viewer())).toEqual([]);
  });

  it("keeps the input order and returns the same contribution objects", () => {
    const first = registered("users", "users.zeta");
    const second = registered("invoices", "invoices.alpha");
    const third = registered(
      "dashboard",
      "dashboard.mid",
      "dashboard.sections",
      ["owner"],
    );
    const result = hiddenContributions(
      [first, registered("dashboard", "dashboard.ok"), second, third],
      "dashboard.sections",
      viewer(),
    );
    expect(summary(result)).toEqual([
      { id: "users.zeta", reason: "not-visible" },
      { id: "invoices.alpha", reason: "module-disabled" },
      { id: "dashboard.mid", reason: "roles" },
    ]);
    expect(result[0].contribution).toBe(first);
    expect(result[1].contribution).toBe(second);
    expect(result[2].contribution).toBe(third);
  });

  it("lists a contribution once with a single reason", () => {
    const result = hiddenContributions(
      [registered("users", "users.card", "dashboard.sections", ["owner"])],
      "dashboard.sections",
      viewer(),
    );
    expect(result).toHaveLength(1);
    expect(Object.keys(result[0]).sort()).toEqual(["contribution", "reason"]);
  });

  it("leaves visibleContributions unchanged", () => {
    const result = visibleContributions(
      [
        registered("dashboard", "dashboard.ok"),
        registered("users", "users.card"),
      ],
      "dashboard.sections",
      viewer(),
    );
    expect(result.map((item) => item.id)).toEqual(["dashboard.ok"]);
  });

  const moduleArb = fc.constantFrom("dashboard", "users", "pages", "invoices");
  const slotArb = fc.constantFrom("dashboard.sections", "account.sections");
  const rolesArb = fc.constantFrom<readonly OrgRole[] | undefined>(
    undefined,
    ["owner"],
    ["admin", "member"],
  );
  const viewerArb = fc.record({
    userRole: fc.constantFrom("user", "admin", "superadmin"),
    orgRole: fc.constantFrom<OrgRole | null>(null, "owner", "admin", "member"),
    multiOrg: fc.boolean(),
  }) as fc.Arbitrary<AccessContext>;

  test.prop([
    fc.array(fc.tuple(moduleArb, slotArb, rolesArb), { maxLength: 10 }),
    viewerArb,
  ])(
    "visible plus hidden is exactly the contributions of the slot, disjoint, hidden in input order",
    (specs, who) => {
      const all = specs.map(([module, slot, roles], index) =>
        registered(module, `c${index}`, slot, roles),
      );
      const visible = visibleContributions(all, "dashboard.sections", who).map(
        (item) => item.id,
      );
      const hidden = hiddenContributions(all, "dashboard.sections", who).map(
        (item) => item.contribution.id,
      );
      const inSlot = all
        .filter((item) => item.slot === "dashboard.sections")
        .map((item) => item.id);
      expect([...visible, ...hidden].sort()).toEqual([...inSlot].sort());
      expect(visible.filter((id) => hidden.includes(id))).toEqual([]);
      const hiddenIndexes = hidden.map((id) => Number(id.slice(1)));
      expect(hiddenIndexes).toEqual([...hiddenIndexes].sort((a, b) => a - b));
    },
  );
});

function anonymous(): AccessContext {
  return { userRole: "user", orgRole: null, multiOrg: false };
}
