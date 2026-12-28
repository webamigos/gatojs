import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { isTestPath } from "./paths.js";
import { splitUntilClosed, withoutText } from "./source-text.js";

export type WorkflowDefinition = {
  path: string;
  constant: string | null;
  models: string[];
};

const FEATURES_DIR = "src/features";
const DEFINITION_CALL = /(?:\bconst\s+(\w+)\s*=\s*)?\bdefineWorkflow\(/g;
const MODEL_PROPERTY = /\bmodel:\s*("+)/g;

function definitionsIn(path: string, source: string): WorkflowDefinition[] {
  const code = withoutText(source);
  return [...code.matchAll(DEFINITION_CALL)].map(
    ({ index, 0: call, 1: name }) => {
      const start = index + call.length;
      const end =
        splitUntilClosed(code, start, {
          separator: ",",
          opening: "([{",
          closing: ")]}",
        })?.end ?? code.length;
      const models = [...code.slice(start, end).matchAll(MODEL_PROPERTY)].map(
        (property) => {
          const textEnd = start + property.index + property[0].length;
          return source.slice(textEnd - property[1].length + 1, textEnd - 1);
        },
      );
      return { path, constant: name ?? null, models };
    },
  );
}

export async function readWorkflowDefinitions(
  projectDir: string,
): Promise<WorkflowDefinition[]> {
  const directory = join(projectDir, FEATURES_DIR);
  if (!existsSync(directory)) {
    return [];
  }
  const entries = await readdir(directory, { recursive: true });
  const paths = entries
    .map((entry) => `${FEATURES_DIR}/${entry.split(sep).join("/")}`)
    .filter((path) => path.endsWith(".ts") && !isTestPath(path))
    .sort();
  const found = await Promise.all(
    paths.map(async (path) =>
      definitionsIn(path, await readFile(join(projectDir, path), "utf8")),
    ),
  );
  return found.flat();
}
