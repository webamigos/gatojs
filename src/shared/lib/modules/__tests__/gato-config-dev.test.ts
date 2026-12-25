// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  defineGatoConfig,
  enabledModuleEntries,
  gatoBrandingOf,
  gatoConfigProblems,
  logRedactionKeysOf,
  type GatoConfig,
} from "../gato-config";
import type { ModuleDef } from "../define-module";

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");

const dashboard: ModuleDef = {
  key: "dashboard",
  nav: [],
  routePrefixes: ["/dashboard"],
};

const TEST_FILE = /\.(test|spec)\.[^.]+$/;

function sourceFiles(directory: string): string[] {
  return fs
    .readdirSync(path.join(repoRoot, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        return entry.name === "__tests__" ? [] : sourceFiles(relative);
      }
      return /\.tsx?$/.test(entry.name) && !TEST_FILE.test(entry.name)
        ? [relative]
        : [];
    });
}

function filesMatching(pattern: RegExp): string[] {
  return ["src/app", "src/i18n", "src/shared"]
    .flatMap(sourceFiles)
    .concat("next.config.ts")
    .filter((file) =>
      pattern.test(fs.readFileSync(path.join(repoRoot, file), "utf8")),
    )
    .sort();
}

describe("dev in src/gato.config.ts", () => {
  it("takes processes with and without args and cwd", () => {
    const config = {
      dev: {
        processes: [
          {
            name: "reports",
            command: "uv",
            args: ["run", "uvicorn", "app:app"],
            cwd: "services/reports",
            portEnv: "PORT",
            urlEnv: "REPORTS_SERVICE_URL",
          },
          {
            name: "drawings",
            command: "go",
            portEnv: "PORT",
            urlEnv: "DRAWINGS_SERVICE_URL",
          },
        ],
      },
    };
    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a process without urlEnv and an unknown field at compile time", () => {
    const configs = [
      defineGatoConfig({
        dev: {
          // @ts-expect-error urlEnv is required
          processes: [{ name: "reports", command: "uv", portEnv: "PORT" }],
        },
      }),
      defineGatoConfig({
        dev: {
          processes: [
            {
              name: "reports",
              command: "uv",
              portEnv: "PORT",
              urlEnv: "REPORTS_SERVICE_URL",
              // @ts-expect-error shell is not a field of a process
              shell: true,
            },
          ],
        },
      }),
    ];
    expect(configs).toHaveLength(2);
  });

  it("is never read by the app, so a mistake in it cannot stop next build or production", () => {
    const config: GatoConfig = Object.defineProperty({}, "dev", {
      enumerable: true,
      get: () => {
        throw new Error("dev was read");
      },
    });
    expect(gatoConfigProblems([dashboard], config)).toEqual([]);
    expect(applyGatoConfig([dashboard], config)).toEqual([dashboard]);
    expect(gatoBrandingOf(config)).toEqual({});
    expect(logRedactionKeysOf(config)).toEqual([]);
    expect(
      enabledModuleEntries([{ module: "dashboard", value: 1 }], config),
    ).toEqual([{ module: "dashboard", value: 1 }]);
  });

  it("only gato-config.ts knows its type and no app code reads the dev block", () => {
    expect(filesMatching(/gato-config-dev/)).toEqual([
      "src/shared/lib/modules/gato-config.ts",
    ]);
    expect(
      filesMatching(
        /\b(?:gatoConfig|config)\??\.dev\b|scripts\/lib\/dev-local/,
      ),
    ).toEqual([]);
  });
});
