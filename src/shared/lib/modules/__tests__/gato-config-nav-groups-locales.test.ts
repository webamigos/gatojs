import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "../define-module";
import { gatoConfigProblems } from "../gato-config";
import { type GatoNavGroup, navGroupProblems } from "../gato-config-nav";

vi.mock("../../../../i18n/locales.generated", () => ({
  locales: ["de", "en"],
  defaultLocale: "de",
}));

const users: ModuleDef = {
  key: "users",
  nav: [
    {
      id: "users.list",
      href: "/users",
      labelKey: "nav",
      icon: "users",
      order: 80,
    },
    {
      id: "users.invitations",
      href: "/invitations",
      labelKey: "nav",
      icon: "users",
      order: 81,
    },
  ],
  routePrefixes: ["/users"],
};

function group(label: Record<string, string>, item: string): GatoNavGroup {
  return { label, icon: "settings", order: 90, items: [item] };
}

describe("the label of a group in a German project under Vitest", () => {
  it.each([
    [{ de: "Einstellungen", en: "Settings" }],
    [{ pl: "Ustawienia", en: "Settings" }],
  ])("accepts exactly the languages of one list: %j", (label) => {
    expect(
      gatoConfigProblems([users], {
        navGroups: { settings: group(label, "users.list") },
      }),
    ).toEqual([]);
  });

  it("asks for the other language of the project next to a German text", () => {
    expect(
      gatoConfigProblems([users], {
        navGroups: {
          settings: group({ de: "Einstellungen" }, "users.list"),
        },
      }),
    ).toEqual(["navGroups.settings.label: missing text for en"]);
  });
});

describe("navGroupProblems", () => {
  it("returns nothing for a configuration without groups", () => {
    expect(navGroupProblems([users], {}, () => ["pl", "en"])).toEqual([]);
  });

  it("asks for the languages required for the label of each group", () => {
    expect(
      navGroupProblems(
        [users],
        {
          navGroups: {
            settings: group({ en: "Settings" }, "users.list"),
            admin: group({ de: "Verwaltung" }, "users.invitations"),
          },
        },
        (label) => ("de" in label ? ["de", "fr"] : ["en", "es"]),
      ),
    ).toEqual([
      "navGroups.settings.label: missing text for es",
      "navGroups.admin.label: missing text for fr",
    ]);
  });

  it("does not ask for a language that is not required", () => {
    expect(
      navGroupProblems(
        [users],
        { navGroups: { settings: group({ en: "Settings" }, "users.list") } },
        () => ["en"],
      ),
    ).toEqual([]);
  });
});
