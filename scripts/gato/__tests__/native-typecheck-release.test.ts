// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const devDependencies = (relative: string): Record<string, string> =>
  (
    JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8")) as {
      devDependencies: Record<string, string>;
    }
  ).devDependencies;

function json<T>(relativePath: string): T {
  return JSON.parse(
    fs.readFileSync(path.join(repoRoot, relativePath), "utf8"),
  ) as T;
}

const scripts = () =>
  json<{ scripts: Record<string, string> }>("package.json").scripts;

const installedVersion = (name: string) =>
  json<{ version: string }>(`node_modules/${name}/package.json`).version;

describe("the typecheck and lint scripts of the repository", () => {
  it("npm run typecheck checks the app and test configs with the native compiler", () => {
    expect(
      (scripts().typecheck ?? "").split("&&").map((command) => command.trim()),
    ).toEqual([
      "node node_modules/typescript-native/bin/tsc --noEmit --incremental false -p tsconfig.app.json",
      "node node_modules/typescript-native/bin/tsc --noEmit --incremental false -p tsconfig.test.json",
    ]);
  });

  it("npm run typecheck:classic checks the app and test configs with the 5.9 compiler", () => {
    expect(
      (scripts()["typecheck:classic"] ?? "")
        .split("&&")
        .map((command) => command.trim()),
    ).toEqual([
      "node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json",
      "node node_modules/typescript/bin/tsc --noEmit -p tsconfig.test.json",
    ]);
  });

  it("npm run lint keeps a cache in node_modules that compares file contents", () => {
    expect(scripts().lint).toBe(
      "eslint --cache --cache-strategy content --cache-location node_modules/.cache/eslint/",
    );
  });

  it("typescript-native is installed as a 7.x compiler", () => {
    expect(installedVersion("typescript-native")).toMatch(/^7\./);
  });

  it("typescript stays a 5.x compiler for the tools that use its API", () => {
    expect(installedVersion("typescript")).toMatch(/^5\./);
  });
});

describe("the packages of the native typecheck", () => {
  it.each(["package.json", "gato/modules/core.json"])(
    "%s installs typescript-native as TypeScript 7.1",
    (manifest) => {
      expect(devDependencies(manifest)["typescript-native"]).toBe(
        "npm:typescript@^7.1.2",
      );
    },
  );

  it.each(["package.json", "gato/modules/core.json"])(
    "%s keeps typescript on 5.x",
    (manifest) => {
      expect(devDependencies(manifest).typescript).toBe("^5");
    },
  );
});
