// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configLeftTestsOut,
  INTEGRATION_TEST_DIRECTORIES,
  leftOutTestPatterns,
} from "../left-out-tests";

let directory: string;
let list: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "left-out-tests-"));
  list = path.join(directory, "left-out.json");
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("leftOutTestPatterns", () => {
  it.each([
    ["not set", undefined],
    ["empty", ""],
  ])("is empty when GATO_LEFT_OUT_TESTS_FILE is %s", (_name, value) => {
    vi.stubEnv("GATO_LEFT_OUT_TESTS_FILE", value);

    expect(leftOutTestPatterns()).toEqual([]);
  });

  it("reads the patterns from the file that GATO_LEFT_OUT_TESTS_FILE names", () => {
    fs.writeFileSync(
      list,
      '["src/app/\\\\[locale\\\\]/x.test.ts", "scripts/y.test.ts"]',
    );
    vi.stubEnv("GATO_LEFT_OUT_TESTS_FILE", list);

    expect(leftOutTestPatterns()).toEqual([
      "src/app/\\[locale\\]/x.test.ts",
      "scripts/y.test.ts",
    ]);
  });

  it("fails when the file does not exist", () => {
    vi.stubEnv("GATO_LEFT_OUT_TESTS_FILE", list);

    expect(() => leftOutTestPatterns()).toThrow("ENOENT");
  });
});

describe("configLeftTestsOut", () => {
  it("is false until a config reads the patterns of that file", () => {
    const other = path.join(directory, "other.json");
    fs.writeFileSync(list, "[]");
    fs.writeFileSync(other, "[]");
    vi.stubEnv("GATO_LEFT_OUT_TESTS_FILE", list);

    expect(configLeftTestsOut(list)).toBe(false);

    leftOutTestPatterns();

    expect(configLeftTestsOut(list)).toBe(true);
    expect(configLeftTestsOut(other)).toBe(false);
  });
});

describe("INTEGRATION_TEST_DIRECTORIES", () => {
  it("has the two directories with integration tests", () => {
    expect(INTEGRATION_TEST_DIRECTORIES).toEqual(["src", "scripts"]);
  });
});
