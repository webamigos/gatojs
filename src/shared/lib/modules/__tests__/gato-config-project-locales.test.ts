import { describe, expect, it, vi } from "vitest";
import * as aliasedLocales from "@/i18n/locales.generated";
import * as projectFile from "../../../../i18n/locales.generated";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
} from "../gato-config";

vi.mock("../../../../i18n/locales.generated", () => ({
  locales: ["de", "en"],
  defaultLocale: "de",
}));

type Texts = Record<string, string>;

function descriptionProblems(description: Texts): string[] {
  return gatoConfigProblems([], defineGatoConfig({ app: { description } }));
}

function footerProblems(footer: Texts): string[] {
  return gatoConfigProblems(
    [],
    defineGatoConfig({ branding: { email: { footer } } }),
  );
}

function rolesConfig(labels: Record<string, Texts>) {
  return defineGatoConfig({
    organizationRoles: Object.fromEntries(
      Object.entries(labels).map(([name, label]) => [
        name,
        { base: "member" as const, label, permissions: [] },
      ]),
    ),
  });
}

function labelProblems(label: Texts): string[] {
  return gatoConfigProblems([], rolesConfig({ accountant: label }));
}

describe("the lists of a German project under Vitest", () => {
  it("keeps the generated file apart from the test locales", () => {
    expect(projectFile.locales).toEqual(["de", "en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });
});

describe("app.description in a German project", () => {
  it("accepts a language that only the generated file has", () => {
    expect(descriptionProblems({ de: "x" })).toEqual([]);
  });

  it("accepts a language that only the test locales have", () => {
    expect(descriptionProblems({ pl: "x" })).toEqual([]);
  });

  it("still limits the length of a German text", () => {
    expect(descriptionProblems({ de: "d".repeat(301) })).toEqual([
      "app.description.de: must be at most 300 characters",
    ]);
  });

  it("refuses a language of neither list", () => {
    expect(descriptionProblems({ de: "x", "not-a-locale": "x" })).toEqual([
      "app.description.not-a-locale: unknown locale: not-a-locale",
    ]);
  });
});

describe("the mail footer in a German project", () => {
  it("accepts a language that only the generated file has", () => {
    expect(footerProblems({ de: "Acme GmbH" })).toEqual([]);
  });

  it("accepts a language that only the test locales have", () => {
    expect(footerProblems({ pl: "Acme Sp. z o.o." })).toEqual([]);
  });

  it("still refuses markup in a German text", () => {
    expect(footerProblems({ de: "Acme <b>" })).toEqual([
      "branding.email.footer.de: must be plain text without < or >",
    ]);
  });

  it("refuses a language of neither list", () => {
    expect(footerProblems({ de: "Acme", "not-a-locale": "Acme" })).toEqual([
      "branding.email.footer.not-a-locale: unknown locale: not-a-locale",
    ]);
  });
});

describe("a role label in a German project", () => {
  it.each([
    [{ de: "Buchhalter", en: "Accountant" }],
    [{ en: "Accountant", de: "Buchhalter" }],
    [{ pl: "Księgowy", en: "Accountant" }],
    [{ en: "Accountant", pl: "Księgowy" }],
  ])("accepts exactly the languages of one list: %j", (label) => {
    expect(labelProblems(label)).toEqual([]);
  });

  it("accepts two roles whose labels fit different lists", () => {
    expect(
      gatoConfigProblems(
        [],
        rolesConfig({
          accountant: { de: "Buchhalter", en: "Accountant" },
          "office-admin": { pl: "Administrator biura", en: "Office admin" },
        }),
      ),
    ).toEqual([]);
  });

  it("does not stop the app from starting with a German label", () => {
    expect(
      applyGatoConfig(
        [],
        rolesConfig({ accountant: { de: "Buchhalter", en: "Accountant" } }),
      ),
    ).toEqual([]);
  });

  it("refuses a label with only the shared language", () => {
    expect(labelProblems({ en: "Accountant" })).toEqual([
      "organizationRoles.accountant.label.pl: a label is required for every project locale",
    ]);
  });

  it("refuses only the label that fits no list", () => {
    expect(
      gatoConfigProblems(
        [],
        rolesConfig({
          accountant: { de: "Buchhalter", en: "Accountant" },
          "office-admin": { en: "Office admin" },
        }),
      ),
    ).toEqual([
      "organizationRoles.office-admin.label.pl: a label is required for every project locale",
    ]);
  });

  it.each([
    [
      { de: "Buchhalter" },
      [
        "organizationRoles.accountant.label.en: a label is required for every project locale",
      ],
    ],
    [
      { de: "Buchhalter", pl: "Księgowy" },
      [
        "organizationRoles.accountant.label.en: a label is required for every project locale",
        "organizationRoles.accountant.label.pl: pl is not a project locale",
      ],
    ],
    [
      { de: "Buchhalter", en: "Accountant", pl: "Księgowy" },
      ["organizationRoles.accountant.label.pl: pl is not a project locale"],
    ],
    [
      { de: "Buchhalter", en: "Accountant", "not-a-locale": "x" },
      [
        "organizationRoles.accountant.label.not-a-locale: not-a-locale is not a project locale",
      ],
    ],
  ])(
    "compares a label with a German text only with the languages of the project: %j",
    (label, expected) => {
      expect(labelProblems(label).sort()).toEqual(expected);
    },
  );

  it("compares a label without a German text with the test locales", () => {
    expect(labelProblems({ pl: "Księgowy" })).toEqual([
      "organizationRoles.accountant.label.en: a label is required for every project locale",
    ]);
  });

  it("refuses a language of neither list next to a full label", () => {
    expect(
      labelProblems({ pl: "Księgowy", en: "Accountant", "not-a-locale": "x" }),
    ).toEqual([
      "organizationRoles.accountant.label.not-a-locale: not-a-locale is not a project locale",
    ]);
  });

  it.each([
    [{}],
    [{ de: "Buchhalter" }],
    [{ pl: "Księgowy" }],
    [{ de: "Buchhalter", pl: "Księgowy" }],
    [{ de: "Buchhalter", en: "Accountant", pl: "Księgowy" }],
    [{ de: "Buchhalter", en: "Accountant", "not-a-locale": "x" }],
  ])("refuses a label that fits neither list exactly: %j", (label) => {
    expect(() =>
      applyGatoConfig([], rolesConfig({ accountant: label })),
    ).toThrow(GatoConfigError);
  });

  it("still refuses an empty text in a label with the languages of the generated file", () => {
    expect(labelProblems({ de: " ", en: "Accountant" })).toEqual([
      "organizationRoles.accountant.label.de: a label is 1 to 40 characters",
    ]);
  });
});
