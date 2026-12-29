import { readFileSync } from "node:fs";
import process from "node:process";

const NOT_AN_OBJECT = "its input is not a JSON object";

class HookInputError extends Error {
  name = "HookInputError";
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readInputObject() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new HookInputError(NOT_AN_OBJECT);
    }
    throw error;
  }
  if (!isPlainObject(input)) {
    throw new HookInputError(NOT_AN_OBJECT);
  }
  return input;
}

export function hookFailureMessage(hookName, error) {
  const detail = error instanceof Error ? error.message : String(error);
  return `The ${hookName} hook could not check this edit: ${detail}. Fix the cause, then edit again.\n`;
}

export function inputBaseDir(input) {
  return typeof input.cwd === "string" ? input.cwd : process.cwd();
}

export function sessionDirOf(input) {
  return process.env.CLAUDE_PROJECT_DIR ?? inputBaseDir(input);
}

export function runHook(hookName, handle) {
  let result;
  try {
    const input = readInputObject();
    const filePath = input.tool_input?.file_path;
    result =
      typeof filePath === "string" && filePath !== ""
        ? handle(input, filePath)
        : { status: 0, stdout: "", stderr: "" };
  } catch (error) {
    result = {
      status: 2,
      stdout: "",
      stderr: hookFailureMessage(hookName, error),
    };
  }
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.status;
}
