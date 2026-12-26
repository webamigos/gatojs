import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { vi } from "vitest";

const PROJECT_ENV_FILES = [".env.local", ".env"];

const SET_BY_THE_TEST_RUN: ReadonlySet<string> = new Set([
  "LOG_LEVEL",
  "NODE_ENV",
  "TARGET_ENV",
]);

function declaredVariables(file: string): string[] {
  return existsSync(file) ? Object.keys(dotenv.parse(readFileSync(file))) : [];
}

export function clearProjectEnv(directory: string = process.cwd()): void {
  const names = PROJECT_ENV_FILES.flatMap((file) =>
    declaredVariables(path.join(directory, file)),
  );
  for (const name of names) {
    if (!SET_BY_THE_TEST_RUN.has(name)) {
      vi.stubEnv(name, undefined);
    }
  }
}
