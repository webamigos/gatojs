import { describe, expect, it } from "vitest";
import { parseLocalesArgs } from "../args.js";

describe("parseLocalesArgs", () => {
  it("reads a comma list and --default", () => {
    expect(parseLocalesArgs(["de,en", "--default", "de"])).toEqual({
      codes: ["de", "en"],
      defaultLocale: "de",
      fill: null,
    });
  });

  it("no arguments asks for the listing", () => {
    expect(parseLocalesArgs([])).toEqual({
      codes: null,
      defaultLocale: null,
      fill: null,
    });
  });

  it("--default alone sets only the default", () => {
    expect(parseLocalesArgs(["--default", "en"])).toEqual({
      codes: null,
      defaultLocale: "en",
      fill: null,
    });
  });

  it("fill <code> asks to fill that locale", () => {
    expect(parseLocalesArgs(["fill", "de"])).toEqual({
      codes: null,
      defaultLocale: null,
      fill: "de",
    });
  });

  it("fill without a code is rejected", () => {
    expect(() => parseLocalesArgs(["fill"])).toThrow(
      "Specify the locale to fill: npx gato locales fill <code>",
    );
  });

  it("fill with --default is rejected", () => {
    expect(() => parseLocalesArgs(["fill", "de", "--default", "en"])).toThrow(
      "gato locales fill takes no --default",
    );
  });

  it("codes separated by a space are rejected as an extra argument", () => {
    expect(() => parseLocalesArgs(["de", "en"])).toThrow(
      "Unexpected argument: en",
    );
  });

  it("fill with two codes is rejected as an extra argument", () => {
    expect(() => parseLocalesArgs(["fill", "de", "x"])).toThrow(
      "Unexpected argument: x",
    );
  });

  it("--default without a value is rejected", () => {
    expect(() => parseLocalesArgs(["de", "--default"])).toThrow(
      "Option --default needs a value",
    );
  });

  it("an empty --default= value is rejected naming the option", () => {
    expect(() => parseLocalesArgs(["de", "--default="])).toThrow(
      new Error("Option --default needs a value"),
    );
  });

  it("an unknown option is rejected", () => {
    expect(() => parseLocalesArgs(["de", "--force"])).toThrow(
      "Unknown option: --force",
    );
  });
});
