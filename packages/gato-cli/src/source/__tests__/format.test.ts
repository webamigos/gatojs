import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  assertSupportedKitFormat,
  SUPPORTED_BASE_FORMATS,
  SUPPORTED_KIT_FORMATS,
  SUPPORTED_LEGACY_STATE_FORMATS,
} from "../kit-format.js";

const unsupported = (format: number) =>
  `This project uses GatoJS format ${format}; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>`;

describe("supported formats", () => {
  it("a project state and a target source must be format 13", () => {
    expect(SUPPORTED_KIT_FORMATS).toEqual([13]);
  });

  it("a base source of update may be any format from 1 to 13", () => {
    expect(SUPPORTED_BASE_FORMATS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
  });

  it("a legacy .wa/kit.json state may be any format from 1 to 12", () => {
    expect(SUPPORTED_LEGACY_STATE_FORMATS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
  });
});

function findRepositoryRoot(start: string): string | null {
  let dir = resolve(start);
  while (!existsSync(join(dir, "gato/gato.json"))) {
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
  return dir;
}

const repositoryRoot = findRepositoryRoot(import.meta.dirname);
const gatoJson = join(repositoryRoot ?? "", "gato/gato.json");

describe.skipIf(!existsSync(gatoJson))("gato/gato.json", () => {
  it("declares gatoFormat 13", () => {
    expect(JSON.parse(readFileSync(gatoJson, "utf8")).gatoFormat).toBe(13);
  });
});

describe("assertSupportedKitFormat", () => {
  it("accepts format 13 of the gato layout", () => {
    expect(() => assertSupportedKitFormat(13)).not.toThrow();
  });

  it.each([1, 2, 11, 12])("rejects format %i of the .wa/ layout", (format) => {
    expect(() => assertSupportedKitFormat(format)).toThrow(
      new Error(unsupported(format)),
    );
  });

  it("rejects format 14, the first one after the supported range", () => {
    expect(() => assertSupportedKitFormat(14)).toThrow(
      new Error(unsupported(14)),
    );
  });

  it("rejects format 0", () => {
    expect(() => assertSupportedKitFormat(0)).toThrow(
      new Error(unsupported(0)),
    );
  });

  test.prop([fc.integer({ min: -1000, max: 1000 }).filter((n) => n !== 13)])(
    "rejects every format other than 13 and names it",
    (format) => {
      expect(() => assertSupportedKitFormat(format)).toThrow(
        new Error(unsupported(format)),
      );
    },
  );
});
