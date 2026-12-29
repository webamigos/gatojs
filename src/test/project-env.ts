import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DotenvParseOutput } from "dotenv";
import { expect, vi } from "vitest";
import { isGatoTest } from "./gato-registries";

const PROJECT_ENV_FILES = [".env.local", ".env"];

const SET_BY_THE_TEST_RUN: ReadonlySet<string> = new Set([
  "LOG_LEVEL",
  "NODE_ENV",
  "TARGET_ENV",
]);

// WHY: vitest.setup.ts runs this inside tests that mock "dotenv"; require() reads the files with the real parser.
const { parse } = createRequire(import.meta.url)("dotenv") as {
  parse: (source: Buffer) => DotenvParseOutput;
};

function declaredVariables(file: string): string[] {
  return existsSync(file) ? Object.keys(parse(readFileSync(file))) : [];
}

function projectEnvNames(directory: string): string[] {
  return PROJECT_ENV_FILES.flatMap((file) =>
    declaredVariables(path.join(directory, file)),
  ).filter((name) => !SET_BY_THE_TEST_RUN.has(name));
}

export function clearProjectEnv(directory: string = process.cwd()): void {
  for (const name of projectEnvNames(directory)) {
    vi.stubEnv(name, undefined);
  }
}

export function hideProjectEnvFromGatoTest(
  testPath: string | undefined = expect.getState().testPath,
  directory: string = process.cwd(),
): void {
  if (testPath === undefined || !isGatoTest(testPath, directory)) {
    return;
  }
  for (const name of projectEnvNames(directory)) {
    delete process.env[name];
  }
}
