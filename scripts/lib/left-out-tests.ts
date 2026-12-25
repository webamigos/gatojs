import { readFileSync } from "node:fs";

export const LEFT_OUT_TESTS_VARIABLE = "GATO_LEFT_OUT_TESTS_FILE";
export const INTEGRATION_TEST_DIRECTORIES = ["src", "scripts"];

export function leftOutTestPatterns(): string[] {
  const file = process.env[LEFT_OUT_TESTS_VARIABLE];
  return file ? (JSON.parse(readFileSync(file, "utf8")) as string[]) : [];
}
