import { describe, expect, it } from "vitest";
import { localCliLines } from "../local-cli.js";

const NOT_DECLARED =
  "gato-cli is not in package.json, so npx can download a stranger's package named gato. Run: npm install -D gato-cli@latest";
const NOT_INSTALLED =
  "node_modules/.bin/gato is missing, so npx can download a stranger's package named gato. Run: npm install";

const DEV = '{ "devDependencies": { "gato-cli": "^1.0.0" } }';
const PROD = '{ "dependencies": { "gato-cli": "^1.0.0" } }';
const WITHOUT =
  '{ "dependencies": { "zod": "^4" }, "devDependencies": { "vitest": "^4" } }';

describe("localCliLines", () => {
  it.each([
    ["devDependencies", DEV],
    ["dependencies", PROD],
  ])("is silent for gato-cli in %s with the bin", (_name, packageJson) => {
    expect(
      localCliLines({ packageJson, binInstalled: true, workspaceCli: false }),
    ).toEqual([]);
  });

  it.each([
    ["devDependencies", DEV],
    ["dependencies", PROD],
  ])(
    "asks for npm install for gato-cli in %s without the bin",
    (_name, packageJson) => {
      expect(
        localCliLines({
          packageJson,
          binInstalled: false,
          workspaceCli: false,
        }),
      ).toEqual([NOT_INSTALLED]);
    },
  );

  it.each([true, false])(
    "reports only the missing dependency when binInstalled is %s",
    (binInstalled) => {
      expect(
        localCliLines({
          packageJson: WITHOUT,
          binInstalled,
          workspaceCli: false,
        }),
      ).toEqual([NOT_DECLARED]);
    },
  );

  it.each([
    ["no package.json", null],
    ["text that is not JSON", "{ not json"],
    ["an empty file", ""],
    ["JSON null", "null"],
    ["a JSON array", "[]"],
    ["a JSON string", '"gato-cli"'],
    ["a JSON number", "3"],
    ["an empty object", "{}"],
    ["null dependencies", '{ "dependencies": null, "devDependencies": null }'],
  ])("reports the missing dependency for %s", (_name, packageJson) => {
    expect(
      localCliLines({ packageJson, binInstalled: true, workspaceCli: false }),
    ).toEqual([NOT_DECLARED]);
  });

  it("is silent in the GatoJS repository with the bin", () => {
    expect(
      localCliLines({
        packageJson: WITHOUT,
        binInstalled: true,
        workspaceCli: true,
      }),
    ).toEqual([]);
  });

  it("asks for npm install in the GatoJS repository without the bin", () => {
    expect(
      localCliLines({
        packageJson: WITHOUT,
        binInstalled: false,
        workspaceCli: true,
      }),
    ).toEqual([NOT_INSTALLED]);
  });
});
