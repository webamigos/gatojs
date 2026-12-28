import {
  editKeepingLineEnds,
  type FileEdit,
  mayBind,
  splitUntilClosed,
  withDoubleQuotes,
  withoutText,
} from "./source-text.js";
import {
  importLine,
  importsName,
  type NamedImport,
  withImports,
} from "./templates/contracts.js";

export const WORKFLOWS_START = "export const workflows = defineWorkflows([";
export const WORKFLOWS_END = "]);";

type Registration = { code: string; text: string };

type WorkflowEntry = {
  path: string;
  workflow: string;
  entry: string;
  imports: readonly NamedImport[];
};

const REGISTERED_CALL = /^\s*registered\(/;

function readRegistrations(
  source: string,
): { entries: Registration[]; insertAt: number } | null {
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
  const entries = list.parts.slice(0, -1).map(({ start, text }) => ({
    code: text,
    text: source.slice(start, start + text.length).trim(),
  }));
  const afterLastComma = list.parts.slice(-1)[0].text;
  return entries.every(({ code: call }) => REGISTERED_CALL.test(call)) &&
    afterLastComma.trim() === ""
    ? { entries, insertAt: list.end }
    : null;
}

export function addWorkflow(source: string, input: WorkflowEntry): FileEdit {
  return editKeepingLineEnds(source, (unixSource) =>
    withWorkflow(unixSource, input),
  );
}

function withWorkflow(source: string, input: WorkflowEntry): FileEdit {
  const { path, workflow, entry, imports } = input;
  const cannotEdit = {
    problem: `Cannot edit workflows in ${path}; add these lines by hand and run the command again:\n${imports.map(importLine).join("\n")}\n${entry.trimEnd()}`,
  };
  const registrations = readRegistrations(source);
  if (registrations === null) {
    return cannotEdit;
  }
  const { entries, insertAt } = registrations;
  const registration = new RegExp(`\\bworkflow:\\s*${workflow}\\b`);
  const existing = entries.find(({ code }) => registration.test(code));
  const missing = imports.filter((wanted) => !importsName(source, wanted));
  if (
    existing !== undefined &&
    `${withDoubleQuotes(existing.text)},` !== entry.trim()
  ) {
    return {
      problem: `${workflow} is already registered in ${path} with other values; change the entry to these lines and run the command again:\n${entry.trimEnd()}`,
    };
  }
  if (existing !== undefined && missing.length === 0) {
    return { next: source };
  }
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
