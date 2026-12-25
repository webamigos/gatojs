import { existsSync, readFileSync, writeFileSync } from "node:fs";

export const LEFT_OUT_TESTS_VARIABLE = "GATO_LEFT_OUT_TESTS_FILE";
export const INTEGRATION_TEST_DIRECTORIES = ["src", "scripts"];

function usedMarker(file: string): string {
  return `${file}.used`;
}

export function leftOutTestPatterns(): string[] {
  const file = process.env[LEFT_OUT_TESTS_VARIABLE];
  if (!file) {
    return [];
  }
  writeFileSync(usedMarker(file), "");
  return JSON.parse(readFileSync(file, "utf8")) as string[];
}

export function configLeftTestsOut(file: string): boolean {
  return existsSync(usedMarker(file));
}
