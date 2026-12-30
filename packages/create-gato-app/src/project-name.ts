import { basename, resolve } from "node:path";

const PROJECT_NAME_PATTERN = /^[a-z][a-z0-9-]{1,49}$/;
const PROJECT_NAME_MAX_LENGTH = 50;
const COMBINING_MARKS = /[̀-ͯ]/g;

export function suggestProjectName(name: string): string | null {
  const suggestion = name
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, PROJECT_NAME_MAX_LENGTH)
    .replace(/-+$/, "");
  return PROJECT_NAME_PATTERN.test(suggestion) ? suggestion : null;
}

export function nameProblem(name: string): string | null {
  if (PROJECT_NAME_PATTERN.test(name)) {
    return null;
  }
  const suggestion = suggestProjectName(name);
  const hint = suggestion === null ? "" : `\nTry: ${suggestion}`;
  return `Project name "${name}": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters${hint}`;
}

export function projectNameProblem(
  cwd: string,
  target: string,
  name?: string | null,
): string | null {
  return nameProblem(name ?? basename(resolve(cwd, target)));
}

export function assertName(name: string): void {
  const problem = nameProblem(name);
  if (problem !== null) {
    throw new Error(problem);
  }
}

export function assertProjectName(
  cwd: string,
  target: string,
  name?: string | null,
): void {
  assertName(name ?? basename(resolve(cwd, target)));
}
