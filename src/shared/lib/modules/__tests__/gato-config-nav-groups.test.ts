import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  type GatoConfig,
  GatoConfigError,
  gatoConfigProblems,
} from "../gato-config";

vi.mock("../../../../i18n/locales.generated", () => ({
  locales: ["pl", "en"],
  defaultLocale: "pl",
}));

type NavGroups = NonNullable<GatoConfig["navGroups"]>;
type NavGroup = NavGroups[string];

function fixtures(): ModuleDef[] {
  return [
    {
      key: "dashboard",
      nav: [
        {
          id: "dashboard.home",
          href: "/dashboard",
          labelKey: "nav",
          icon: "layout-dashboard",
          order: 10,
        },
        {
          href: "/without-id",
          labelKey: "nav",
          icon: "box",
          order: 20,
        },
      ],
      routePrefixes: ["/dashboard"],
    },
    {
      key: "users",
      nav: [
        {
          id: "users.list",
          href: "/users",
          labelKey: "nav",
          icon: "users",
          order: 80,
        },
      ],
      routePrefixes: ["/users"],
    },
    {
      key: "audit-logs",
      nav: [
        {
          id: "audit-logs.list",
          href: "/audit-log",
          labelKey: "nav",
          icon: "scroll-text",
          order: 90,
        },
      ],
      routePrefixes: ["/audit-log"],
    },
  ];
}

function group(changes: Partial<NavGroup> = {}): NavGroup {
  return {
    label: { pl: "Ustawienia", en: "Settings" },
    icon: "settings",
    order: 90,
    items: ["users.list"],
    ...changes,
  };
}

function problemsOf(
  navGroups: NavGroups,
  config: Omit<GatoConfig, "navGroups"> = {},
): string[] {
  return gatoConfigProblems(fixtures(), { ...config, navGroups });
}

const groupId = fc.stringMatching(/^[a-z][a-z0-9]{0,8}(-[a-z0-9]{1,6}){0,3}$/);
const wrongGroupId = fc.stringMatching(/^[a-z]{0,5}[A-Z .!/@ąż][a-z0-9]{0,5}$/);

describe("navGroups.<group>.items", () => {
  it("accepts entries of several modules in one group", () => {
    expect(
      problemsOf({
        settings: group({ items: ["audit-logs.list", "users.list"] }),
      }),
    ).toEqual([]);
  });

  it("accepts different entries in two groups", () => {
    expect(
      problemsOf({
        settings: group({ items: ["users.list"] }),
        admin: group({ items: ["audit-logs.list"] }),
      }),
    ).toEqual([]);
  });

  it.each([
    ["users.lst", "navGroups.settings.items: unknown nav id: users.lst"],
    ["users", "navGroups.settings.items: unknown nav id: users"],
    ["/users", "navGroups.settings.items: unknown nav id: /users"],
    ["USERS.LIST", "navGroups.settings.items: unknown nav id: USERS.LIST"],
    ["constructor", "navGroups.settings.items: unknown nav id: constructor"],
    ["undefined", "navGroups.settings.items: unknown nav id: undefined"],
  ])("refuses %s, which is no nav id", (id, problem) => {
    expect(problemsOf({ settings: group({ items: [id] }) })).toEqual([problem]);
  });

  it("names each unknown id next to a known one", () => {
    expect(
      problemsOf({
        settings: group({ items: ["users.lst", "users.list", "audit.list"] }),
      }).sort(),
    ).toEqual([
      "navGroups.settings.items: unknown nav id: audit.list",
      "navGroups.settings.items: unknown nav id: users.lst",
    ]);
  });

  it("refuses an entry that an earlier group already has", () => {
    expect(
      problemsOf({
        settings: group({ items: ["users.list"] }),
        admin: group({ items: ["audit-logs.list", "users.list"] }),
      }),
    ).toEqual([
      "navGroups.admin.items: users.list is already in the group settings",
    ]);
  });

  it("names the group that comes first in the configuration, not in the alphabet or by order", () => {
    expect(
      problemsOf({
        admin: group({ items: ["users.list"], order: 95 }),
        settings: group({ items: ["users.list"], order: 5 }),
      }),
    ).toEqual([
      "navGroups.settings.items: users.list is already in the group admin",
    ]);
  });

  it("refuses an entry listed twice in one group", () => {
    expect(
      problemsOf({
        settings: group({
          items: ["users.list", "audit-logs.list", "users.list"],
        }),
      }),
    ).toEqual(["navGroups.settings.items: users.list is listed twice"]);
  });

  it("refuses a group without entries", () => {
    expect(problemsOf({ settings: group({ items: [] }) })).toEqual([
      "navGroups.settings.items: must have at least one nav id",
    ]);
  });
});

describe("navGroups.<group>.items and the settings of modules", () => {
  it("accepts an entry of a module that is turned off", () => {
    expect(
      problemsOf(
        { settings: group({ items: ["users.list", "audit-logs.list"] }) },
        { modules: { "audit-logs": { enabled: false } } },
      ),
    ).toEqual([]);
  });

  it("accepts a group whose only entry is of a module that is turned off", () => {
    expect(
      problemsOf(
        { settings: group({ items: ["audit-logs.list"] }) },
        { modules: { "audit-logs": { enabled: false } } },
      ),
    ).toEqual([]);
  });

  it("accepts a hidden entry", () => {
    expect(
      problemsOf(
        { settings: group({ items: ["users.list"] }) },
        { modules: { users: { nav: { "users.list": { hidden: true } } } } },
      ),
    ).toEqual([]);
  });

  it("still refuses an unknown id when its module is turned off", () => {
    expect(
      problemsOf(
        { settings: group({ items: ["audit-logs.lst"] }) },
        { modules: { "audit-logs": { enabled: false } } },
      ),
    ).toEqual(["navGroups.settings.items: unknown nav id: audit-logs.lst"]);
  });
});

describe("navGroups.<group>.label", () => {
  it.each<[string, NavGroup["label"], string[]]>([
    [
      "has no Polish text",
      { en: "Settings" },
      ["navGroups.settings.label: missing text for pl"],
    ],
    [
      "has no English text",
      { pl: "Ustawienia" },
      ["navGroups.settings.label: missing text for en"],
    ],
    [
      "has an empty text",
      { pl: "", en: "Settings" },
      ["navGroups.settings.label: missing text for pl"],
    ],
    [
      "has a blank text",
      { pl: "Ustawienia", en: " \t " },
      ["navGroups.settings.label: missing text for en"],
    ],
    [
      "has no text",
      {},
      [
        "navGroups.settings.label: missing text for en",
        "navGroups.settings.label: missing text for pl",
      ],
    ],
  ])("is refused when it %s", (_case, label, problems) => {
    expect(problemsOf({ settings: group({ label }) }).sort()).toEqual(problems);
  });
});

describe("navGroups.<group>.order", () => {
  it.each([[0], [-5], [12.5]])("accepts %d", (order) => {
    expect(problemsOf({ settings: group({ order }) })).toEqual([]);
  });

  it.each([
    ["NaN", Number.NaN],
    ["a word", "last"],
    ["a number written as text", "90"],
    ["an empty text", ""],
  ])("refuses %s", (_case, order) => {
    expect(problemsOf({ settings: group({ order: order as number }) })).toEqual(
      ["navGroups.settings.order: must be a number"],
    );
  });
});

describe("the id of a group", () => {
  it.each([["settings"], ["my-settings"], ["area-51"], ["constructor"]])(
    "accepts %s",
    (id) => {
      expect(problemsOf({ [id]: group() })).toEqual([]);
    },
  );

  it.each([
    [
      "Settings!",
      "navGroups.Settings!: use lower-case letters, digits and dashes",
    ],
    [
      "Settings",
      "navGroups.Settings: use lower-case letters, digits and dashes",
    ],
    [
      "settings!",
      "navGroups.settings!: use lower-case letters, digits and dashes",
    ],
    [
      "!settings",
      "navGroups.!settings: use lower-case letters, digits and dashes",
    ],
    [
      "my settings",
      "navGroups.my settings: use lower-case letters, digits and dashes",
    ],
    [
      "my_settings",
      "navGroups.my_settings: use lower-case letters, digits and dashes",
    ],
    [
      "settings\n",
      "navGroups.settings\n: use lower-case letters, digits and dashes",
    ],
    ["", "navGroups.: use lower-case letters, digits and dashes"],
  ])("refuses %j", (id, problem) => {
    expect(problemsOf({ [id]: group() })).toEqual([problem]);
  });

  test.prop([groupId])(
    "accepts every id of lower-case letters, digits and dashes",
    (id) => {
      expect(problemsOf({ [id]: group() })).toEqual([]);
    },
  );

  test.prop([wrongGroupId])("refuses every id with another character", (id) => {
    expect(problemsOf({ [id]: group() })).toEqual([
      `navGroups.${id}: use lower-case letters, digits and dashes`,
    ]);
  });
});

describe("the problems of navGroups together", () => {
  it("are all reported, each with the path of its group", () => {
    expect(
      problemsOf({
        settings: group({ items: [], order: Number.NaN }),
        Admin: group({ items: ["users.lst"], label: { en: "Admin" } }),
      }).sort(),
    ).toEqual([
      "navGroups.Admin.items: unknown nav id: users.lst",
      "navGroups.Admin.label: missing text for pl",
      "navGroups.Admin: use lower-case letters, digits and dashes",
      "navGroups.settings.items: must have at least one nav id",
      "navGroups.settings.order: must be a number",
    ]);
  });

  it("are reported next to the problems of other settings", () => {
    expect(
      problemsOf(
        { settings: group({ items: [] }) },
        { timezone: "Mars/Base" },
      ).sort(),
    ).toEqual([
      "navGroups.settings.items: must have at least one nav id",
      "timezone: not an IANA time zone: Mars/Base",
    ]);
  });

  it("stop the start of the app", () => {
    const start = () =>
      applyGatoConfig(fixtures(), {
        navGroups: { settings: group({ items: ["users.lst"] }) },
      });
    expect(start).toThrow(GatoConfigError);
    expect(start).toThrow(
      "Invalid src/gato.config.ts:\n- navGroups.settings.items: unknown nav id: users.lst",
    );
  });
});

describe("applyGatoConfig and navGroups", () => {
  it.each<[string, GatoConfig]>([
    ["no navGroups", {}],
    ["navGroups: undefined", { navGroups: undefined }],
    ["navGroups without a group", { navGroups: {} }],
    ["a correct group", { navGroups: { settings: group() } }],
  ])("returns the modules unchanged with %s", (_case, config) => {
    expect(gatoConfigProblems(fixtures(), config)).toEqual([]);
    expect(applyGatoConfig(fixtures(), config)).toEqual(fixtures());
  });

  it("still leaves out a module that is turned off when its entry is in a group", () => {
    expect(
      applyGatoConfig(fixtures(), {
        modules: { "audit-logs": { enabled: false } },
        navGroups: { settings: group({ items: ["audit-logs.list"] }) },
      }).map((moduleDef) => moduleDef.key),
    ).toEqual(["dashboard", "users"]);
  });
});
