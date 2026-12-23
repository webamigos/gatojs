import { readFile } from "node:fs/promises";
import { createRequire as createProjectRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { compareCodePoint } from "../compare.js";
import {
  endsValue,
  isPunctuation,
  isWord,
  lastPropertyThatCanSet,
  propertyName,
  propertyValue,
  readBrackets,
  tokenize,
} from "./module-source.js";
import type { GatoState } from "../manifest/schema.js";
import type { Token } from "./module-source.js";
import { registeredFeatures } from "./registered-features.js";
import { generatedHeader } from "./registry.js";

export const ICON_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const ICON_PROBLEM =
  'write the nav icon as a string, for example icon: "receipt" (gato generate reads it as text)';
const NAV_PROBLEM =
  "write nav as a list of objects in this file (gato generate reads the icons as text)";
const DEFINITION_PROBLEM =
  "write the module as an object in this file: export default defineModule({ nav: [...] }) (gato generate reads the icons as text)";
const NOT_INSTALLED_NOTE =
  "Icon names were not checked: lucide-react is not installed. Run npm install, then npm run gato -- generate";
const NO_LIST_NOTE =
  "lucide-react is installed, but its icon list was not found, so icon names were not checked.";
const LIBRARY_LISTS = [
  "dist/esm/dynamicIconImports.mjs",
  "dist/esm/dynamicIconImports.js",
];
const LIBRARY_NAME = /^\s*["']?([a-z0-9-]+)["']?\s*:\s*\(\)\s*=>\s*import\(/gm;

async function readIfExists(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  });
}

type NavIcons = { icons: string[] } | { problem: string };

function typeArgumentsEnd(tokens: readonly Token[], opening: number): number {
  let depth = 0;
  for (let index = opening; index < tokens.length; index += 1) {
    if (isPunctuation(tokens[index], "<")) {
      depth += 1;
    } else if (
      isPunctuation(tokens[index], ">") &&
      !isPunctuation(tokens[index - 1], "=")
    ) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return tokens.length;
}

function defineModuleArgument(
  tokens: readonly Token[],
  index: number,
): Token[] | null {
  if (!isWord(tokens[index], "defineModule")) {
    return null;
  }
  const opening = isPunctuation(tokens[index + 1], "<")
    ? typeArgumentsEnd(tokens, index + 1) + 1
    : index + 1;
  return isPunctuation(tokens[opening], "(")
    ? (readBrackets(tokens, opening).parts[0] ?? [])
    : null;
}

function isDefaultExport(tokens: readonly Token[], index: number): boolean {
  return (
    isWord(tokens[index], "default") &&
    (isWord(tokens[index - 1], "export") ||
      isWord(tokens[index - 1], "as") ||
      (isPunctuation(tokens[index - 1], "{") &&
        isWord(tokens[index - 2], "export") &&
        !isWord(tokens[index + 1], "as")))
  );
}

function moduleDefinition(tokens: readonly Token[]): Token[] | null {
  const exported = tokens.findIndex((_, index) =>
    isDefaultExport(tokens, index),
  );
  if (exported !== -1 && isPunctuation(tokens[exported + 1], "{")) {
    return tokens.slice(exported + 1);
  }
  const exportedArgument = defineModuleArgument(tokens, exported + 1);
  if (exported !== -1 && exportedArgument !== null) {
    return exportedArgument;
  }
  const definitions = tokens
    .map((_, index) => defineModuleArgument(tokens, index))
    .filter((definition) => definition !== null);
  if (definitions.length === 1) {
    return definitions[0];
  }
  const cannotHaveNav =
    exported === -1 ||
    ["number", "string"].includes(tokens[exported + 1]?.kind ?? "");
  return cannotHaveNav && definitions.length === 0 ? null : [];
}

function itemIcon(
  item: readonly Token[],
): { icon: string } | { problem: string } {
  const { parts } = readBrackets(item, 0);
  const property = lastPropertyThatCanSet(parts, "icon") ?? [];
  const value = propertyValue(property);
  if (value?.[0]?.kind === "string" && endsValue(value[1])) {
    return { icon: value[0].value };
  }
  const isOverwritten =
    parts.some((part) => propertyName(part) === "icon") &&
    propertyName(property) === null;
  return { problem: isOverwritten ? NAV_PROBLEM : ICON_PROBLEM };
}

function navItemIcons(nav: readonly Token[]): NavIcons {
  const list = propertyValue(nav);
  if (list === null || !isPunctuation(list[0], "[")) {
    return { problem: NAV_PROBLEM };
  }
  const { parts: items, end } = readBrackets(list, 0);
  const isPlainList =
    endsValue(list[end + 1]) &&
    items.every(
      (item) =>
        isPunctuation(item[0], "{") &&
        endsValue(item[readBrackets(item, 0).end + 1]),
    );
  if (!isPlainList) {
    return { problem: NAV_PROBLEM };
  }
  const icons: string[] = [];
  for (const item of items) {
    const result = itemIcon(item);
    if ("problem" in result) {
      return result;
    }
    icons.push(result.icon);
  }
  return { icons };
}

export function readNavIcons(source: string): NavIcons {
  const definition = moduleDefinition(tokenize(source));
  if (definition === null) {
    return { icons: [] };
  }
  if (!isPunctuation(definition[0], "{")) {
    return { problem: DEFINITION_PROBLEM };
  }
  const nav = lastPropertyThatCanSet(readBrackets(definition, 0).parts, "nav");
  return nav === undefined ? { icons: [] } : navItemIcons(nav);
}

export function iconExportName(name: string): string {
  const words = name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return `${words.join("")}Icon`;
}

type IconLibrary = {
  isInstalled: boolean;
  names: ReadonlySet<string> | null;
};

function findLibrary(projectDir: string): {
  isInstalled: boolean;
  directory: string | null;
} {
  const projectRequire = createProjectRequire(
    join(resolve(projectDir), "package.json"),
  );
  try {
    const packageJson = projectRequire.resolve("lucide-react/package.json");
    return { isInstalled: true, directory: dirname(packageJson) };
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "MODULE_NOT_FOUND") {
      return { isInstalled: false, directory: null };
    }
    if (code === "ERR_PACKAGE_PATH_NOT_EXPORTED") {
      return { isInstalled: true, directory: null };
    }
    throw error;
  }
}

async function readIconLibrary(projectDir: string): Promise<IconLibrary> {
  const { isInstalled, directory } = findLibrary(projectDir);
  if (directory === null) {
    return { isInstalled, names: null };
  }
  for (const file of LIBRARY_LISTS) {
    const source = (await readIfExists(join(directory, file))) ?? "";
    const names = new Set(
      [...source.matchAll(LIBRARY_NAME)].map((match) => match[1]),
    );
    if (names.size > 0) {
      return { isInstalled, names };
    }
  }
  return { isInstalled, names: null };
}

export async function readLucideNames(
  projectDir: string,
): Promise<ReadonlySet<string> | null> {
  return (await readIconLibrary(projectDir)).names;
}

function editDistance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let row = 1; row <= from.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= to.length; column += 1) {
      const replaced =
        previous[column - 1] + (from[row - 1] === to[column - 1] ? 0 : 1);
      current.push(
        Math.min(replaced, previous[column] + 1, current[column - 1] + 1),
      );
    }
    previous = current;
  }
  return previous[to.length];
}

export function iconSuggestion(
  name: string,
  known: ReadonlySet<string>,
): string {
  const limit = Math.max(1, Math.floor(name.length / 3));
  const [closest] = [...known]
    .map((candidate) => ({
      candidate,
      distance: editDistance(name, candidate),
    }))
    .filter(({ distance }) => distance <= limit)
    .sort(
      (a, b) =>
        a.distance - b.distance || compareCodePoint(a.candidate, b.candidate),
    );
  return closest === undefined ? "" : ` Did you mean "${closest.candidate}"?`;
}

function uncheckedNotes(
  library: IconLibrary,
  names: readonly string[],
): string[] {
  if (library.names !== null || names.length === 0) {
    return [];
  }
  return [library.isInstalled ? NO_LIST_NOTE : NOT_INSTALLED_NOTE];
}

export async function checkNavIcons(
  projectDir: string,
  state: GatoState,
): Promise<{ names: string[]; notes: string[] }> {
  const library = await readIconLibrary(projectDir);
  const known = library.names;
  const names: string[] = [];
  const problems: string[] = [];
  const missing = new Set<string>();
  for (const feature of registeredFeatures(state)) {
    const file = feature.moduleFile;
    const source = await readIfExists(join(projectDir, file));
    if (source === null) {
      continue;
    }
    const result = readNavIcons(source);
    if ("problem" in result) {
      problems.push(`${file}: ${result.problem}`);
      continue;
    }
    for (const icon of result.icons) {
      const isName = ICON_NAME.test(icon);
      if (known === null ? isName : known.has(icon)) {
        names.push(icon);
      } else if (isName && !feature.isModuleFileOwnedByProject) {
        names.push(icon);
        missing.add(
          `Module "${feature.moduleKey}" uses the icon "${icon}", which the installed lucide-react does not have. Run npm install.`,
        );
      } else {
        problems.push(
          `${file}: unknown icon "${icon}" in module ${feature.name}.${iconSuggestion(icon, known ?? new Set())} All names: https://lucide.dev/icons`,
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(problems.join("\n"));
  }
  return { names, notes: [...uncheckedNotes(library, names), ...missing] };
}

export function renderNavIcons(names: readonly string[]): string {
  const sorted = [...new Set(names)].sort(compareCodePoint);
  const exported = [...new Set(sorted.map(iconExportName))].sort(
    compareCodePoint,
  );
  const imports = [
    ...(exported.length === 0
      ? []
      : [`import { ${exported.join(", ")} } from "lucide-react";`]),
    'import type { LucideIcon } from "lucide-react";',
  ];
  const entries = sorted.map(
    (name) =>
      `  ${name.includes("-") ? JSON.stringify(name) : name}: ${iconExportName(name)},\n`,
  );
  const body = entries.length === 0 ? "" : `\n${entries.join("")}`;
  return `${generatedHeader()}\n${imports.join("\n")}\n\nexport const navIcons: Readonly<Record<string, LucideIcon>> = {${body}};\n`;
}
