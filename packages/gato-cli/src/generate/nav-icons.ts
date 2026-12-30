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
const GROUPS_PROBLEM =
  'write navGroups in the object of defineGatoConfig in this file, after any spread, with each group as an object: navGroups: { settings: { icon: "settings", ... } } (gato generate reads the icons as text)';
const NOT_INSTALLED_NOTE =
  "Icon names were not checked: lucide-react is not installed. Run npm install, then npm run gato -- generate";
const NO_LIST_NOTE =
  "lucide-react is installed, but its icon list was not found, so icon names were not checked.";
export const GATO_CONFIG_FILE = "src/gato.config.ts";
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

function definitionArgument(
  tokens: readonly Token[],
  index: number,
  defineFunction: string,
): Token[] | null {
  if (!isWord(tokens[index], defineFunction)) {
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

function exportedDefinition(
  tokens: readonly Token[],
  defineFunction: string,
): Token[] | null {
  const exported = tokens.findIndex((_, index) =>
    isDefaultExport(tokens, index),
  );
  if (exported !== -1 && isPunctuation(tokens[exported + 1], "{")) {
    return tokens.slice(exported + 1);
  }
  const exportedArgument = definitionArgument(
    tokens,
    exported + 1,
    defineFunction,
  );
  if (exported !== -1 && exportedArgument !== null) {
    return exportedArgument;
  }
  const definitions = tokens
    .map((_, index) => definitionArgument(tokens, index, defineFunction))
    .filter((definition) => definition !== null);
  if (definitions.length === 1) {
    return definitions[0];
  }
  const definesNothing =
    exported === -1 ||
    ["number", "string"].includes(tokens[exported + 1]?.kind ?? "");
  return definesNothing && definitions.length === 0 ? null : [];
}

function objectIcon(
  object: readonly Token[],
  problems: { icon: string; overwritten: string },
): { icon: string } | { problem: string } {
  const { parts } = readBrackets(object, 0);
  const property = lastPropertyThatCanSet(parts, "icon") ?? [];
  const value = propertyValue(property);
  if (value?.[0]?.kind === "string" && endsValue(value[1])) {
    return { icon: value[0].value };
  }
  const isOverwritten =
    parts.some((part) => propertyName(part) === "icon") &&
    propertyName(property) === null;
  return { problem: isOverwritten ? problems.overwritten : problems.icon };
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
    const result = objectIcon(item, {
      icon: ICON_PROBLEM,
      overwritten: NAV_PROBLEM,
    });
    if ("problem" in result) {
      return result;
    }
    icons.push(result.icon);
  }
  return { icons };
}

export function readNavIcons(source: string): NavIcons {
  const definition = exportedDefinition(tokenize(source), "defineModule");
  if (definition === null) {
    return { icons: [] };
  }
  if (!isPunctuation(definition[0], "{")) {
    return { problem: DEFINITION_PROBLEM };
  }
  const nav = lastPropertyThatCanSet(readBrackets(definition, 0).parts, "nav");
  return nav === undefined ? { icons: [] } : navItemIcons(nav);
}

function objectParts(value: readonly Token[] | null): Token[][] | null {
  if (value === null || !isPunctuation(value[0], "{")) {
    return null;
  }
  const { parts, end } = readBrackets(value, 0);
  return endsValue(value[end + 1]) ? parts : null;
}

interface GroupIcon {
  group: string;
  icon: string;
}

type NavGroupIcons = { icons: GroupIcon[] } | { problem: string };

function groupIcons(navGroups: readonly Token[]): NavGroupIcons {
  const setting = propertyValue(navGroups);
  if (setting?.length === 1 && isWord(setting[0], "undefined")) {
    return { icons: [] };
  }
  const groups = objectParts(setting);
  if (groups === null) {
    return { problem: GROUPS_PROBLEM };
  }
  const icons: GroupIcon[] = [];
  for (const property of groups) {
    const group = propertyName(property);
    const value = propertyValue(property);
    if (group === null || value === null || objectParts(value) === null) {
      return { problem: GROUPS_PROBLEM };
    }
    const result = objectIcon(value, {
      icon: `write the icon of the group ${group} as a string, for example icon: "settings" (gato generate reads it as text)`,
      overwritten: `write the icon of the group ${group} as a string after the spread, for example { ...base, icon: "settings" } (gato generate reads it as text)`,
    });
    if ("problem" in result) {
      return result;
    }
    icons.push({ group, icon: result.icon });
  }
  return { icons };
}

function mentionsNavGroups(tokens: readonly Token[]): boolean {
  return tokens.some(
    (token, index) =>
      isWord(token, "navGroups") ||
      (token.kind === "string" &&
        token.value === "navGroups" &&
        isPunctuation(tokens[index + 1], ":")),
  );
}

// WHY: a project may build its configuration from variables and spreads. Only navGroups has to be
// readable, so the rest of the file is refused only when it holds navGroups out of reach.
export function readNavGroupIcons(source: string): NavGroupIcons {
  const tokens = tokenize(source);
  const definition = exportedDefinition(tokens, "defineGatoConfig");
  if (definition === null) {
    return { icons: [] };
  }
  const parts = isPunctuation(definition[0], "{")
    ? readBrackets(definition, 0).parts
    : null;
  if (parts?.some((part) => propertyName(part) === "navGroups")) {
    return groupIcons(lastPropertyThatCanSet(parts, "navGroups") ?? []);
  }
  const isFullyReadable =
    parts !== null && parts.every((part) => propertyName(part) !== null);
  return !isFullyReadable && mentionsNavGroups(tokens)
    ? { problem: GROUPS_PROBLEM }
    : { icons: [] };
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

function unknownIconProblem(
  file: string,
  owner: string,
  icon: string,
  known: ReadonlySet<string> | null,
): string {
  return `${file}: unknown icon "${icon}" in ${owner}.${iconSuggestion(icon, known ?? new Set())} All names: https://lucide.dev/icons`;
}

function isKnownIcon(icon: string, known: ReadonlySet<string> | null): boolean {
  return known === null ? ICON_NAME.test(icon) : known.has(icon);
}

async function checkNavGroupIcons(
  projectDir: string,
  known: ReadonlySet<string> | null,
): Promise<{ names: string[]; problems: string[] }> {
  const source = await readIfExists(join(projectDir, GATO_CONFIG_FILE));
  const result = readNavGroupIcons(source ?? "");
  if ("problem" in result) {
    return { names: [], problems: [`${GATO_CONFIG_FILE}: ${result.problem}`] };
  }
  return {
    names: result.icons.map(({ icon }) => icon),
    problems: result.icons
      .filter(({ icon }) => !isKnownIcon(icon, known))
      .map(({ group, icon }) =>
        unknownIconProblem(GATO_CONFIG_FILE, `the group ${group}`, icon, known),
      ),
  };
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
      if (isKnownIcon(icon, known)) {
        names.push(icon);
      } else if (ICON_NAME.test(icon) && !feature.isModuleFileOwnedByProject) {
        names.push(icon);
        missing.add(
          `Module "${feature.moduleKey}" uses the icon "${icon}", which the installed lucide-react does not have. Run npm install.`,
        );
      } else {
        problems.push(
          unknownIconProblem(file, `module ${feature.name}`, icon, known),
        );
      }
    }
  }
  const groups = await checkNavGroupIcons(projectDir, known);
  names.push(...groups.names);
  problems.push(...groups.problems);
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
