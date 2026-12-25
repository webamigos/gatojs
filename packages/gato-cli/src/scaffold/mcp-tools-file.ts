import { splitUntilClosed, withoutText } from "./source-text.js";
import {
  importsName,
  type NamedImport,
  withImports,
} from "./templates/contracts.js";
import { toolsCall } from "./templates/mcp-tool.js";

const QUOTED_KEY = /^\s*("+)\s*:/;
const QUOTES = ['"', "'", "`"];

export function wireName(key: string): string {
  return key.replaceAll(".", "_");
}

function readTools(
  source: string,
  feature: string,
): { keys: string[]; insertAt: number } | null {
  const { opening, closing } = toolsCall(feature);
  const code = withoutText(source);
  const callStart = code.indexOf(withoutText(opening));
  if (callStart === -1 || !source.startsWith(opening, callStart)) {
    return null;
  }
  const object = splitUntilClosed(code, callStart + opening.length, {
    separator: ",",
    opening: "([{",
    closing: ")]}",
  });
  if (object === null) {
    return null;
  }
  const insertAt = object.end - closing.indexOf("}");
  if (!code.startsWith(`\n${closing}`, insertAt - 1)) {
    return null;
  }
  const entries = object.parts.slice(0, -1);
  const afterLastComma = object.parts.slice(-1)[0].text;
  const keys = entries.flatMap(({ start, text }) => {
    const key = QUOTED_KEY.exec(text);
    if (key === null) {
      return [];
    }
    const keyStart = start + text.indexOf('"');
    return [source.slice(keyStart + 1, keyStart + key[1].length - 1)];
  });
  return keys.length === entries.length && afterLastComma.trim() === ""
    ? { keys, insertAt }
    : null;
}

function mentionsKey(source: string, key: string): boolean {
  return QUOTES.some((quote) => source.includes(`${quote}${key}${quote}`));
}

function isImported(
  source: string,
  feature: string,
  { name, from }: NamedImport,
): boolean {
  const aliasPath = from.replace(/^\.\//, `@/features/${feature}/`);
  return [from, aliasPath].some((path) =>
    importsName(source, { name, from: path }),
  );
}

// WHY: only a use such as z.object is followed by a dot; every other place may bind the name.
function mayBind(source: string, name: string): boolean {
  return new RegExp(`\\b${name}\\b(?!\\s*\\.)`).test(withoutText(source));
}

export function addTool(
  source: string,
  input: {
    feature: string;
    path: string;
    key: string;
    entry: string;
    imports: readonly NamedImport[];
  },
): { next: string } | { problem: string } {
  const { feature, path, key, entry, imports } = input;
  const cannotEdit = {
    problem: `Cannot edit ${path}; add "${key}" to its defineMcpTools call by hand`,
  };
  const tools = readTools(source, feature);
  if (tools === null) {
    return cannotEdit;
  }
  if (tools.keys.includes(key)) {
    return { problem: `Tool ${key} already exists in ${path}` };
  }
  const sameWireName = tools.keys.find(
    (existing) => wireName(existing) === wireName(key),
  );
  if (sameWireName !== undefined) {
    return {
      problem: `Tool keys ${sameWireName} and ${key} have the same wire name ${wireName(key)}`,
    };
  }
  const missing = imports.filter(
    (wanted) => !isImported(source, feature, wanted),
  );
  if (
    mentionsKey(source, key) ||
    missing.some(({ name }) => mayBind(source, name))
  ) {
    return cannotEdit;
  }
  const { insertAt } = tools;
  return {
    next: withImports(
      `${source.slice(0, insertAt)}${entry}${source.slice(insertAt)}`,
      missing,
    ),
  };
}
