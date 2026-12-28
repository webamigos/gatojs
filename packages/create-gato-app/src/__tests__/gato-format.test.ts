import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  formatRefusal,
  gatoFormatOf,
  SUPPORTED_GATO_FORMATS,
} from "../gato-format.js";

const DOWNLOAD_REFUSAL =
  "GatoJS v0.120.1 needs a newer create-gato-app (you are running 0.4.16). Run: npx create-gato-app@latest my-app";
const SOURCE_REFUSAL =
  "This GatoJS source needs a newer create-gato-app (you are running 0.6.5). Run: npx create-gato-app@latest shop";

describe("gatoFormatOf", () => {
  it("returns the integer gatoFormat of a parsed gato.json", () => {
    expect(gatoFormatOf({ gatoFormat: 22 })).toBe(22);
  });

  it("returns gatoFormat 13 next to other gato.json fields", () => {
    expect(gatoFormatOf({ version: "0.60.0", gatoFormat: 13 })).toBe(13);
  });

  it("returns null for a gatoFormat written as a string", () => {
    expect(gatoFormatOf({ gatoFormat: "22" })).toBeNull();
  });

  it("returns null for a fractional gatoFormat", () => {
    expect(gatoFormatOf({ gatoFormat: 21.5 })).toBeNull();
  });

  it("returns null for null", () => {
    expect(gatoFormatOf(null)).toBeNull();
  });

  it("returns null for an object without gatoFormat", () => {
    expect(gatoFormatOf({})).toBeNull();
  });

  it.each([
    ["undefined", undefined],
    ["a number", 22],
    ["a string", "22"],
    ["an array", [22]],
    ["a null gatoFormat", { gatoFormat: null }],
    ["a boolean gatoFormat", { gatoFormat: true }],
    ["a NaN gatoFormat", { gatoFormat: Number.NaN }],
    ["an infinite gatoFormat", { gatoFormat: Number.POSITIVE_INFINITY }],
    ["a legacy kitFormat only", { kitFormat: 12 }],
  ])("returns null for %s", (_label, value) => {
    expect(gatoFormatOf(value)).toBeNull();
  });

  test.prop([fc.integer()])(
    "returns any integer gatoFormat unchanged",
    (format) => {
      expect(gatoFormatOf({ gatoFormat: format })).toBe(format);
    },
  );

  test.prop([
    fc.double({ noNaN: true }).filter((value) => !Number.isInteger(value)),
  ])("returns null for any non-integer number", (format) => {
    expect(gatoFormatOf({ gatoFormat: format })).toBeNull();
  });

  test.prop([fc.string()])("returns null for any string gatoFormat", (text) => {
    expect(gatoFormatOf({ gatoFormat: text })).toBeNull();
  });
});

describe("SUPPORTED_GATO_FORMATS", () => {
  it("includes format 13, the first GatoJS format, and format 28", () => {
    expect(SUPPORTED_GATO_FORMATS).toContain(13);
    expect(SUPPORTED_GATO_FORMATS).toContain(28);
  });
});

describe("formatRefusal", () => {
  it("for a download of an unsupported format names the version, the running version and the target", () => {
    expect(
      formatRefusal({
        gatoVersion: "0.120.1",
        format: 99,
        packageVersion: "0.4.16",
        target: "my-app",
      }),
    ).toBe(DOWNLOAD_REFUSAL);
  });

  it("for a source without a version speaks of this GatoJS source", () => {
    expect(
      formatRefusal({
        gatoVersion: null,
        format: 99,
        packageVersion: "0.6.5",
        target: "shop",
      }),
    ).toBe(SOURCE_REFUSAL);
  });

  it("keeps the target exactly as the user typed it", () => {
    expect(
      formatRefusal({
        gatoVersion: "0.121.1",
        format: 29,
        packageVersion: "0.6.5",
        target: "./apps/web",
      }),
    ).toBe(
      "GatoJS v0.121.1 needs a newer create-gato-app (you are running 0.6.5). Run: npx create-gato-app@latest ./apps/web",
    );
  });

  it("returns null for format 24 of GatoJS v0.129.0", () => {
    expect(
      formatRefusal({
        gatoVersion: "0.129.0",
        format: 24,
        packageVersion: "0.6.5",
        target: "my-app",
      }),
    ).toBeNull();
  });

  it.each([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28])(
    "returns null for supported format %i, from a download and from a source",
    (format) => {
      expect(
        formatRefusal({
          gatoVersion: "0.121.1",
          format,
          packageVersion: "0.6.5",
          target: "my-app",
        }),
      ).toBeNull();
      expect(
        formatRefusal({
          gatoVersion: null,
          format,
          packageVersion: "0.6.5",
          target: "my-app",
        }),
      ).toBeNull();
    },
  );

  it("returns null for every format in SUPPORTED_GATO_FORMATS", () => {
    expect(SUPPORTED_GATO_FORMATS.length).toBeGreaterThan(0);
    for (const format of SUPPORTED_GATO_FORMATS) {
      expect(
        formatRefusal({
          gatoVersion: "0.121.1",
          format,
          packageVersion: "0.6.5",
          target: "my-app",
        }),
      ).toBeNull();
    }
  });

  it.each([12, 29, 0, -1, 99])("refuses unsupported format %i", (format) => {
    expect(
      formatRefusal({
        gatoVersion: "0.120.1",
        format,
        packageVersion: "0.4.16",
        target: "my-app",
      }),
    ).toBe(DOWNLOAD_REFUSAL);
  });

  test.prop([
    fc.integer().filter((format) => format < 13 || format > 28),
    fc.stringMatching(/^[a-z][a-z0-9-]{1,20}$/),
    fc.stringMatching(/^\d{1,2}\.\d{1,3}\.\d{1,3}$/),
  ])(
    "a refusal from a source always ends with the latest command for the typed target and names the running version",
    (format, target, packageVersion) => {
      const message = formatRefusal({
        gatoVersion: null,
        format,
        packageVersion,
        target,
      });
      expect(message).toBe(
        `This GatoJS source needs a newer create-gato-app (you are running ${packageVersion}). Run: npx create-gato-app@latest ${target}`,
      );
    },
  );
});
