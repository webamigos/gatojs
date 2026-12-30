import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import { applyGatoConfig, type GatoConfig } from "../gato-config";
import type { ModuleDef } from "../define-module";
import { getNavEntries, getNavTree, type NavEntry } from "../nav";

type NavGroups = NonNullable<GatoConfig["navGroups"]>;

const DASHBOARD: NavEntry = {
  id: "dashboard.home",
  href: "/dashboard",
  labelPath: "dashboard.nav",
  icon: "layout-dashboard",
  order: 10,
};
const USERS: NavEntry = {
  id: "users.list",
  href: "/users",
  labelPath: "users.nav",
  icon: "users",
  order: 80,
};
const AUDIT_LOG: NavEntry = {
  id: "audit-logs.list",
  href: "/audit-log",
  labelPath: "audit-logs.nav",
  icon: "scroll-text",
  order: 90,
};
const ORGANIZATION: NavEntry = {
  id: "organizations.settings",
  href: "/organization",
  labelPath: "organizations.nav-settings",
  icon: "settings",
  order: 95,
};
const WITHOUT_ID: NavEntry = {
  href: "/notes",
  labelPath: "notes.nav",
  icon: "box",
  order: 90,
};

const SETTINGS = {
  label: { en: "Settings", pl: "Ustawienia" },
  icon: "settings",
  order: 90,
  items: ["audit-logs.list", "users.list"],
};
const GROUPS: NavGroups = { settings: SETTINGS };

function outline(tree: ReturnType<typeof getNavTree>) {
  return tree.map((node) =>
    "entries" in node
      ? { [node.id]: node.entries.map(({ href }) => href) }
      : node.href,
  );
}

describe("getNavTree", () => {
  it("puts the entries of a group in the order of its items, whatever their own order", () => {
    expect(
      getNavTree([DASHBOARD, USERS, AUDIT_LOG, ORGANIZATION], GROUPS),
    ).toEqual([
      DASHBOARD,
      {
        id: "settings",
        label: { en: "Settings", pl: "Ustawienia" },
        icon: "settings",
        order: 90,
        entries: [AUDIT_LOG, USERS],
      },
      ORGANIZATION,
    ]);
  });

  it("gives a group only the entries that the person sees", () => {
    expect(outline(getNavTree([DASHBOARD, AUDIT_LOG], GROUPS))).toEqual([
      "/dashboard",
      { settings: ["/audit-log"] },
    ]);
  });

  it("leaves out a group without a visible entry", () => {
    expect(getNavTree([DASHBOARD, ORGANIZATION], GROUPS)).toEqual([
      DASHBOARD,
      ORGANIZATION,
    ]);
  });

  it("puts an entry before a group with the same order, also when the entry comes later", () => {
    expect(
      outline(getNavTree([USERS, AUDIT_LOG, WITHOUT_ID, ORGANIZATION], GROUPS)),
    ).toEqual([
      "/notes",
      { settings: ["/audit-log", "/users"] },
      "/organization",
    ]);
  });

  it("sorts groups by order, not by their place in the configuration", () => {
    expect(
      outline(
        getNavTree([DASHBOARD, USERS, AUDIT_LOG], {
          late: { ...SETTINGS, order: 9, items: ["users.list"] },
          early: { ...SETTINGS, order: -1, items: ["audit-logs.list"] },
        }),
      ),
    ).toEqual([{ early: ["/audit-log"] }, { late: ["/users"] }, "/dashboard"]);
  });

  it("keeps the given order of entries with the same order", () => {
    expect(
      getNavTree([WITHOUT_ID, { ...ORGANIZATION, order: 90 }, USERS], {
        settings: { ...SETTINGS, order: 100 },
      }).map((node) => ("entries" in node ? node.id : node.href)),
    ).toEqual(["/notes", "/organization", "settings"]);
  });

  it("does not put an entry without an id in a group", () => {
    expect(
      getNavTree([WITHOUT_ID], {
        settings: { ...SETTINGS, items: ["undefined", "/notes"] },
      }),
    ).toEqual([WITHOUT_ID]);
  });

  it.each([
    ["undefined", undefined],
    ["empty", {}],
  ])("returns the same list when the groups are %s", (_name, groups) => {
    expect(
      getNavTree([DASHBOARD, USERS, WITHOUT_ID, AUDIT_LOG], groups),
    ).toEqual([DASHBOARD, USERS, WITHOUT_ID, AUDIT_LOG]);
  });

  it("does not change the entries or the configuration", () => {
    const entries = Object.freeze([DASHBOARD, USERS, AUDIT_LOG]);
    const items = Object.freeze(["audit-logs.list", "users.list"]);

    expect(
      outline(
        getNavTree(entries, {
          settings: Object.freeze({ ...SETTINGS, items }),
        }),
      ),
    ).toEqual(["/dashboard", { settings: ["/audit-log", "/users"] }]);
  });

  const menu = fc
    .uniqueArray(fc.integer({ min: 0, max: 40 }), { maxLength: 12 })
    .chain((numbers) =>
      fc.tuple(
        ...numbers.map((number) =>
          fc.record({
            number: fc.constant(number),
            named: fc.boolean(),
            order: fc.integer({ min: -3, max: 3 }),
            group: fc.constantFrom("none", "a", "b", "c"),
          }),
        ),
      ),
    );
  const groupOrders = fc.record({
    a: fc.integer({ min: -3, max: 3 }),
    b: fc.integer({ min: -3, max: 3 }),
    c: fc.integer({ min: -3, max: 3 }),
  });

  test.prop([menu, groupOrders])(
    "has every visible entry exactly once, sorted, and no empty group",
    (rows, orders) => {
      const entries: NavEntry[] = rows
        .map(({ number, named, order }) => ({
          ...(named ? { id: `m.${number}` } : {}),
          href: `/${number}`,
          labelPath: `m.${number}`,
          icon: "box",
          order,
        }))
        .sort((left, right) => left.order - right.order);
      const itemsOf = (name: string) => [
        `hidden.${name}`,
        ...rows
          .filter(({ group }) => group === name)
          .map(({ number }) => `m.${number}`),
      ];

      const tree = getNavTree(entries, {
        a: { ...SETTINGS, order: orders.a, items: itemsOf("a") },
        b: { ...SETTINGS, order: orders.b, items: itemsOf("b") },
        c: { ...SETTINGS, order: orders.c, items: itemsOf("c") },
      });

      const shown = tree.flatMap((node) =>
        "entries" in node ? node.entries : [node],
      );
      expect(shown.map(({ href }) => href).sort()).toEqual(
        entries.map(({ href }) => href).sort(),
      );
      for (const [index, node] of tree.entries()) {
        expect("entries" in node ? node.entries.length : 1).toBeGreaterThan(0);
        expect(tree[index - 1]?.order ?? -3).toBeLessThanOrEqual(node.order);
      }
    },
  );
});

describe("getNavTree on the entries of getNavEntries", () => {
  const modules: ModuleDef[] = [
    {
      key: "home",
      nav: [
        {
          id: "home.start",
          href: "/start",
          labelKey: "nav",
          icon: "house",
          order: 10,
        },
      ],
      routePrefixes: ["/start"],
    },
    {
      key: "people",
      nav: [
        {
          id: "people.list",
          href: "/people",
          labelKey: "nav",
          icon: "users",
          order: 80,
        },
      ],
      routePrefixes: ["/people"],
      roles: ["owner"],
    },
    {
      key: "history",
      nav: [
        {
          id: "history.list",
          href: "/history",
          labelKey: "nav",
          icon: "scroll-text",
          order: 90,
        },
      ],
      routePrefixes: ["/history"],
      roles: ["owner", "admin"],
    },
  ];
  const groups: NavGroups = {
    settings: { ...SETTINGS, items: ["history.list", "people.list"] },
  };

  function menuOf(
    orgRole: AccessContext["orgRole"],
    config: GatoConfig["modules"] = {},
  ) {
    const entries = getNavEntries(
      { userRole: "user", orgRole, multiOrg: false },
      applyGatoConfig(modules, { modules: config }),
    );
    return outline(getNavTree(entries, groups));
  }

  it("an owner sees both pages of the group", () => {
    expect(menuOf("owner")).toEqual([
      "/start",
      { settings: ["/history", "/people"] },
    ]);
  });

  it("an admin sees the group with one page", () => {
    expect(menuOf("admin")).toEqual(["/start", { settings: ["/history"] }]);
  });

  it("a member does not see the group", () => {
    expect(menuOf("member")).toEqual(["/start"]);
  });

  it("a person without a role in the organization sees nothing", () => {
    expect(menuOf(null)).toEqual([]);
  });

  it("an entry that the configuration hides stays hidden in a group", () => {
    expect(
      menuOf("owner", {
        history: { nav: { "history.list": { hidden: true } } },
      }),
    ).toEqual(["/start", { settings: ["/people"] }]);
  });

  it("an entry of a module that is turned off is skipped in a group", () => {
    expect(menuOf("owner", { people: { enabled: false } })).toEqual([
      "/start",
      { settings: ["/history"] },
    ]);
  });
});
