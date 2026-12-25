import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { parseCreateArgs, parseLocales } from "../args.js";
import { usage } from "../cli.js";

const LOCALE_CODE = /^[a-z]{2,3}(-([A-Z]{2}|[0-9]{3}))?$/;

describe("parseLocales", () => {
  it.each([
    ["en", ["en"]],
    ["pl", ["pl"]],
    ["de", ["de"]],
    ["de,en", ["de", "en"]],
    ["pt-BR,fil,es-419", ["pt-BR", "fil", "es-419"]],
    [" de , en ", ["de", "en"]],
  ])("%j gives %j", (value, expected) => {
    expect(parseLocales(value)).toEqual(expected);
  });

  it.each([
    ["EN", 'invalid locale "EN": use "en"'],
    ["en_us", 'invalid locale "en_us": use "en-US"'],
    ["pt-br", 'invalid locale "pt-br": use "pt-BR"'],
    [
      "english",
      'invalid locale "english": use a language code like "en" or "pt-BR"',
    ],
    ["pl,EN", 'invalid locale "EN": use "en"'],
    ["en,iw", 'invalid locale "iw": use "he"'],
    ["in", 'invalid locale "in": use "id"'],
    ["und", 'invalid locale "und": use a language code like "en" or "pt-BR"'],
  ])("%j is rejected with %s", (value, message) => {
    expect(() => parseLocales(value)).toThrow(message);
  });

  it.each(["en,en", "pl,en,pl"])("%j is rejected as a duplicate", (value) => {
    expect(() => parseLocales(value)).toThrow(
      "locales must not contain duplicates",
    );
  });

  it.each([
    [
      "EN,en_us",
      'invalid locale "EN": use "en"; invalid locale "en_us": use "en-US"',
    ],
    [
      "en,EN,en",
      'invalid locale "EN": use "en"; locales must not contain duplicates',
    ],
  ])("%j reports every problem in one message", (value, message) => {
    expect(() => parseLocales(value)).toThrow(new Error(message));
  });

  it.each(["", ","])("%j is rejected as empty", (value) => {
    expect(() => parseLocales(value)).toThrow("locales must not be empty");
  });

  test.prop([
    fc.uniqueArray(
      fc
        .stringMatching(LOCALE_CODE)
        .filter(
          (code) =>
            code !== "und" && Intl.getCanonicalLocales(code)[0] === code,
        ),
      { minLength: 1 },
    ),
  ])(
    "any list of distinct canonical codes parses back to the same list",
    (codes) => {
      expect(parseLocales(codes.join(","))).toEqual(codes);
    },
  );
});

describe("parseCreateArgs: --locales and --default-locale", () => {
  it("without either flag both are null", () => {
    expect(parseCreateArgs(["app"])).toMatchObject({
      locales: null,
      defaultLocale: null,
    });
  });

  it("--locales en is accepted without pl", () => {
    expect(parseCreateArgs(["app", "--locales", "en"]).locales).toEqual(["en"]);
  });

  it("--locales de,en --default-locale de reads both", () => {
    expect(
      parseCreateArgs(["app", "--locales", "de,en", "--default-locale", "de"]),
    ).toMatchObject({ locales: ["de", "en"], defaultLocale: "de" });
  });

  it("--default-locale=pt-BR is read in the = form", () => {
    expect(
      parseCreateArgs(["app", "--default-locale=pt-BR"]).defaultLocale,
    ).toBe("pt-BR");
  });

  it("--locales EN is rejected with the canonical form", () => {
    expect(() => parseCreateArgs(["app", "--locales", "EN"])).toThrow(
      'invalid locale "EN": use "en"',
    );
  });

  it("--default-locale EN is rejected with the canonical form", () => {
    expect(() => parseCreateArgs(["app", "--default-locale", "EN"])).toThrow(
      'invalid locale "EN": use "en"',
    );
  });

  it("--default-locale without a value is rejected", () => {
    expect(() => parseCreateArgs(["app", "--default-locale"])).toThrow(
      "Option --default-locale needs a value",
    );
  });
});

describe("gato create usage", () => {
  it("documents --locales <codes> and --default-locale <code>", () => {
    const line = usage()
      .split("\n")
      .find((text) => text.startsWith("  npx gato-cli@latest create <dir>"));
    expect(line).toContain("--locales <codes>");
    expect(line).toContain("--default-locale <code>");
  });
});
