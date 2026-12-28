import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  assertSupportedGatoFormat,
  SUPPORTED_BASE_FORMATS,
  SUPPORTED_GATO_FORMATS,
  SUPPORTED_LEGACY_STATE_FORMATS,
} from "../format.js";

const unsupported = (format: number) =>
  `This project uses GatoJS format ${format}; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>`;

describe("supported formats", () => {
  it("a project state and a target source may be format 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27 or 28", () => {
    expect(SUPPORTED_GATO_FORMATS).toEqual([
      13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    ]);
  });

  it("a base source of update may be any format from 1 to 28", () => {
    expect(SUPPORTED_BASE_FORMATS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 23, 24, 25, 26, 27, 28,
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
  it("declares gatoFormat 28", () => {
    expect(JSON.parse(readFileSync(gatoJson, "utf8")).gatoFormat).toBe(28);
  });
});

const stateJson = join(repositoryRoot ?? "", ".gato/state.json");

describe.skipIf(!existsSync(stateJson))(".gato/state.json", () => {
  it("declares gatoFormat 28", () => {
    expect(JSON.parse(readFileSync(stateJson, "utf8")).gatoFormat).toBe(28);
  });
});

describe("assertSupportedGatoFormat", () => {
  it("accepts format 13 of the gato layout", () => {
    expect(() => assertSupportedGatoFormat(13)).not.toThrow();
  });

  it.each([1, 2, 11, 12])("rejects format %i of the .wa/ layout", (format) => {
    expect(() => assertSupportedGatoFormat(format)).toThrow(
      new Error(unsupported(format)),
    );
  });

  it("accepts format 14, the one that carries requiresCore", () => {
    expect(() => assertSupportedGatoFormat(14)).not.toThrow();
  });

  it("accepts format 15, the one that adds src/devtools.generated.ts", () => {
    expect(() => assertSupportedGatoFormat(15)).not.toThrow();
  });

  it("accepts format 16, the one that adds the Mail catalog kind", () => {
    expect(() => assertSupportedGatoFormat(16)).not.toThrow();
  });

  it("accepts format 17, the one that adds the emails catalog kind", () => {
    expect(() => assertSupportedGatoFormat(17)).not.toThrow();
  });

  it("accepts format 18, the one that adds the log-sink.ts module file", () => {
    expect(() => assertSupportedGatoFormat(18)).not.toThrow();
  });

  it("accepts format 19, the one that adds defaultLocale and any locale code", () => {
    expect(() => assertSupportedGatoFormat(19)).not.toThrow();
  });

  it("accepts format 20, the one that adds src/public-files.generated.ts", () => {
    expect(() => assertSupportedGatoFormat(20)).not.toThrow();
  });

  it("accepts format 21, the one that adds the mail-transport.ts module file", () => {
    expect(() => assertSupportedGatoFormat(21)).not.toThrow();
  });

  it("accepts format 22, the one that adds the signup.ts and signup.server.ts module files", () => {
    expect(() => assertSupportedGatoFormat(22)).not.toThrow();
  });

  it("accepts format 23, the one that scopes five users.* events to the user", () => {
    expect(() => assertSupportedGatoFormat(23)).not.toThrow();
  });

  it("accepts format 24, the one that marks webhook events in the catalog", () => {
    expect(() => assertSupportedGatoFormat(24)).not.toThrow();
  });

  it("accepts format 25, the one that adds src/nav-icons.generated.ts", () => {
    expect(() => assertSupportedGatoFormat(25)).not.toThrow();
  });

  it("accepts format 26, the one whose instructions need the gato bin in the project", () => {
    expect(() => assertSupportedGatoFormat(26)).not.toThrow();
  });

  it("accepts format 27, the one that lets auth.ts export authPlugins", () => {
    expect(() => assertSupportedGatoFormat(27)).not.toThrow();
  });

  it("accepts format 28, the one that adds the workflows.ts module file", () => {
    expect(() => assertSupportedGatoFormat(28)).not.toThrow();
  });

  it("rejects format 29, the first one after the supported range", () => {
    expect(() => assertSupportedGatoFormat(29)).toThrow(
      new Error(unsupported(29)),
    );
  });

  it("gato-cli 0.38.0, which supports formats 13 to 22, refuses format 23 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(23, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22]),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 23; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("gato-cli 0.39.0, which supports formats 13 to 23, refuses format 24 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(
        24,
        [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      ),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 24; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("a gato-cli that supports formats 13 to 24 refuses format 25 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(
        25,
        [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
      ),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 25; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("gato-cli 0.41.0, which supports formats 13 to 25, refuses format 26 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(
        26,
        [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
      ),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 26; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("gato-cli 0.42.0, which supports formats 13 to 26, refuses format 27 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(
        27,
        [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26],
      ),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 27; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("a gato-cli that supports formats 13 to 27 refuses format 28 with the update gato-cli message", () => {
    expect(() =>
      assertSupportedGatoFormat(
        28,
        [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27],
      ),
    ).toThrow(
      new Error(
        "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );
  });

  it("rejects format 0", () => {
    expect(() => assertSupportedGatoFormat(0)).toThrow(
      new Error(unsupported(0)),
    );
  });

  test.prop([
    fc
      .integer({ min: -1000, max: 1000 })
      .filter(
        (n) =>
          n !== 13 &&
          n !== 14 &&
          n !== 15 &&
          n !== 16 &&
          n !== 17 &&
          n !== 18 &&
          n !== 19 &&
          n !== 20 &&
          n !== 21 &&
          n !== 22 &&
          n !== 23 &&
          n !== 24 &&
          n !== 25 &&
          n !== 26 &&
          n !== 27 &&
          n !== 28,
      ),
  ])(
    "rejects every format other than 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27 and 28 and names it",
    (format) => {
      expect(() => assertSupportedGatoFormat(format)).toThrow(
        new Error(unsupported(format)),
      );
    },
  );
});
