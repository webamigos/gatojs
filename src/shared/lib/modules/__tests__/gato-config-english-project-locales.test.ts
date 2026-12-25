import { describe, expect, it, vi } from "vitest";
import * as aliasedLocales from "@/i18n/locales.generated";
import * as projectFile from "../../../../i18n/locales.generated";
import { defineGatoConfig, gatoConfigProblems } from "../gato-config";

vi.mock("../../../../i18n/locales.generated", () => ({
  locales: ["en"],
  defaultLocale: "en",
}));

function labelProblems(label: Record<string, string>): string[] {
  return gatoConfigProblems(
    [],
    defineGatoConfig({
      organizationRoles: {
        accountant: { base: "member", label, permissions: [] },
      },
    }),
  );
}

describe("a role label in an English project under Vitest", () => {
  it("runs with a generated list that is a part of the test list", () => {
    expect(projectFile.locales).toEqual(["en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });

  it("needs only English", () => {
    expect(labelProblems({ en: "Accountant" })).toEqual([]);
  });

  it("accepts the languages of the test locales", () => {
    expect(labelProblems({ pl: "Księgowy", en: "Accountant" })).toEqual([]);
  });

  it("still requires English next to a Polish text", () => {
    expect(labelProblems({ pl: "Księgowy" })).toEqual([
      "organizationRoles.accountant.label.en: a label is required for every project locale",
    ]);
  });
});
