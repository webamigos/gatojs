import { mayBind, splitUntilClosed, withoutText } from "./source-text.js";
import {
  importLine,
  importsName,
  type NamedImport,
  withImports,
} from "./templates/contracts.js";

export const WORKFLOWS_START = "export const workflows = defineWorkflows([";
export const WORKFLOWS_END = "]);";

const REGISTERED_CALL = /^\s*registered\(/;

function readRegistrations(
  source: string,
): { entries: string[]; insertAt: number } | null {
  const code = withoutText(source);
  const callStart = code.indexOf(WORKFLOWS_START);
  if (callStart === -1) {
    return null;
  }
  const list = splitUntilClosed(code, callStart + WORKFLOWS_START.length, {
    separator: ",",
    opening: "([{",
    closing: ")]}",
  });
  if (list === null || !code.startsWith(`\n${WORKFLOWS_END}`, list.end - 1)) {
    return null;
  }
  const entries = list.parts.slice(0, -1).map(({ text }) => text);
  const afterLastComma = list.parts.slice(-1)[0].text;
  return entries.every((entry) => REGISTERED_CALL.test(entry)) &&
    afterLastComma.trim() === ""
    ? { entries, insertAt: list.end }
    : null;
}

export function addWorkflow(
  source: string,
  input: {
    path: string;
    workflow: string;
    entry: string;
    imports: readonly NamedImport[];
  },
): { next: string } | { problem: string } {
  const { path, workflow, entry, imports } = input;
  const cannotEdit = {
    problem: `Cannot edit workflows in ${path}; add these lines by hand:\n${imports.map(importLine).join("\n")}\n${entry.trimEnd()}`,
  };
  const registrations = readRegistrations(source);
  if (registrations === null) {
    return cannotEdit;
  }
  const { entries, insertAt } = registrations;
  const registration = new RegExp(`\\bworkflow:\\s*${workflow}\\b`);
  if (entries.some((text) => registration.test(text))) {
    return { problem: `${workflow} is already registered in ${path}` };
  }
  const missing = imports.filter((wanted) => !importsName(source, wanted));
  if (missing.some(({ name }) => mayBind(source, name))) {
    return cannotEdit;
  }
  return {
    next: withImports(
      `${source.slice(0, insertAt)}${entry}${source.slice(insertAt)}`,
      missing,
    ),
  };
}
