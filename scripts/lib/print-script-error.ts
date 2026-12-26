/* eslint-disable no-console -- a command-line script: the console is its output */
import { missingEnvFileHint } from "./missing-env-file";

export function printScriptError(error: unknown): void {
  console.error(error instanceof Error ? error.message : error);
  const hint = missingEnvFileHint(process.cwd(), process.env);
  if (hint !== null) {
    console.error(hint);
  }
}
