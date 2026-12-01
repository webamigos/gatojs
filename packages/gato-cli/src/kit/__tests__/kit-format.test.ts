import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  assertSupportedKitFormat,
  SUPPORTED_KIT_FORMATS,
} from "../kit-format.js";

describe("SUPPORTED_KIT_FORMATS", () => {
  it("lists formats 1 to 13", () => {
    expect(SUPPORTED_KIT_FORMATS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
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
  it("accepts format 1 of projects created before kitFormat existed", () => {
    expect(() => assertSupportedKitFormat(1)).not.toThrow();
  });

  it("accepts format 2", () => {
    expect(() => assertSupportedKitFormat(2)).not.toThrow();
  });

  it("accepts format 3 with the self-host regions", () => {
    expect(() => assertSupportedKitFormat(3)).not.toThrow();
  });

  it("accepts format 4 with the gato.config registries", () => {
    expect(() => assertSupportedKitFormat(4)).not.toThrow();
  });

  it("accepts format 5 with the gatoBranding client registry", () => {
    expect(() => assertSupportedKitFormat(5)).not.toThrow();
  });

  it("accepts format 6 with the moduleEvents and moduleSubscribers server registry", () => {
    expect(() => assertSupportedKitFormat(6)).not.toThrow();
  });

  it("accepts format 7 with the moduleSlots and clientModuleSlots registries", () => {
    expect(() => assertSupportedKitFormat(7)).not.toThrow();
  });

  it("accepts format 8 with the moduleCommandHooks server registry", () => {
    expect(() => assertSupportedKitFormat(8)).not.toThrow();
  });

  it("accepts format 9 with the clientComponentOverrides client registry", () => {
    expect(() => assertSupportedKitFormat(9)).not.toThrow();
  });

  it("accepts format 10 with the moduleSetups server registry", () => {
    expect(() => assertSupportedKitFormat(10)).not.toThrow();
  });

  it("accepts format 11 with the extension points catalog", () => {
    expect(() => assertSupportedKitFormat(11)).not.toThrow();
  });

  it("accepts format 12 with the server registry split and module scripts", () => {
    expect(() => assertSupportedKitFormat(12)).not.toThrow();
  });

  it("rejects format 99 with the message naming gato-cli@latest and the npx fallback", () => {
    expect(() => assertSupportedKitFormat(99)).toThrow(
      new Error(
        "This project uses kit format 99; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>",
      ),
    );
  });

  it("accepts format 13 of a source in the gato/ layout", () => {
    expect(() => assertSupportedKitFormat(13)).not.toThrow();
  });

  it("rejects format 14, the first one after the supported range", () => {
    expect(() => assertSupportedKitFormat(14)).toThrow(
      new Error(
        "This project uses kit format 14; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>",
      ),
    );
  });

  it("rejects format 0", () => {
    expect(() => assertSupportedKitFormat(0)).toThrow(
      new Error(
        "This project uses kit format 0; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>",
      ),
    );
  });

  test.prop([
    fc
      .integer({ min: -1000, max: 1000 })
      .filter(
        (n) =>
          n !== 1 &&
          n !== 2 &&
          n !== 3 &&
          n !== 4 &&
          n !== 5 &&
          n !== 6 &&
          n !== 7 &&
          n !== 8 &&
          n !== 9 &&
          n !== 10 &&
          n !== 11 &&
          n !== 12 &&
          n !== 13,
      ),
  ])("rejects every format other than 1 to 13 and names it", (format) => {
    expect(() => assertSupportedKitFormat(format)).toThrow(
      new Error(
        `This project uses kit format ${format}; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>`,
      ),
    );
  });
});
