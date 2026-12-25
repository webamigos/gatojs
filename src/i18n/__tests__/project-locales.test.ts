import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import * as aliasedLocales from "@/i18n/locales.generated";
import * as projectFile from "../locales.generated";
import { isProjectLocale, projectLocales } from "../project-locales";

vi.mock("../locales.generated", () => ({
  locales: ["de", "en"],
  defaultLocale: "de",
}));

describe("the lists of a German project under Vitest", () => {
  it("keeps the generated file apart from the test locales", () => {
    expect(projectFile.locales).toEqual(["de", "en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });
});

describe("projectLocales", () => {
  it("has the languages of both lists once", () => {
    expect([...projectLocales].sort()).toEqual(["de", "en", "pl"]);
  });
});

describe("isProjectLocale", () => {
  it("accepts a language that only the generated file has", () => {
    expect(isProjectLocale("de")).toBe(true);
  });

  it("accepts a language that only the test locales have", () => {
    expect(isProjectLocale("pl")).toBe(true);
  });

  it("accepts a language of both lists", () => {
    expect(isProjectLocale("en")).toBe(true);
  });

  it.each(["not-a-locale", "", "DE", "d", "de-DE", " de", "de,en", "length"])(
    "refuses %j",
    (code) => {
      expect(isProjectLocale(code)).toBe(false);
    },
  );

  test.prop([fc.string().filter((code) => !["de", "en", "pl"].includes(code))])(
    "refuses every code outside both lists",
    (code) => {
      expect(isProjectLocale(code)).toBe(false);
    },
  );
});
