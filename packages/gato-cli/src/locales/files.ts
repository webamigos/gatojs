import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { compareCodePoint } from "../compare.js";
import { featureNameFromGlob } from "../manifest/feature-glob.js";
import type { GatoState, ModuleManifest } from "../manifest/schema.js";
import { shortList } from "../update/short-list.js";
import { fillMessages, isTree, type MessageTree } from "./messages.js";

export type SourceOverrides = ReadonlyMap<string, string>;

export type LocaleMessageFile = {
  path: string;
  source: string;
  shipped: boolean;
};

const SOURCE_LOCALE = "en";
const CORE_MESSAGES_DIR = "src/app/messages";
const SHIPPED_MESSAGE_FILE =
  /^(?:src\/app\/messages|src\/features\/[^/]+\/i18n)\/([^/]+)\.json$/;

export type FillState = Pick<GatoState, "locales" | "projectModules"> & {
  modules: Record<
    string,
    {
      manifest: ModuleManifest;
      files: Record<string, string> | readonly string[];
    }
  >;
};

function pathsOf(files: Record<string, string> | readonly string[]): string[] {
  return Array.isArray(files) ? [...files] : Object.keys(files);
}

function shippedPaths(state: FillState): Set<string> {
  return new Set(
    Object.values(state.modules).flatMap((entry) => pathsOf(entry.files)),
  );
}

export function shippedLocales(state: FillState): string[] {
  const codes = new Set<string>();
  for (const path of shippedPaths(state)) {
    const code = SHIPPED_MESSAGE_FILE.exec(path)?.[1];
    if (code !== undefined) {
      codes.add(code);
    }
  }
  return [...codes].sort(compareCodePoint);
}

function coreMessagePath(locale: string): string {
  return `${CORE_MESSAGES_DIR}/${locale}.json`;
}

function featureMessagePath(feature: string, locale: string): string {
  return `src/features/${feature}/i18n/${locale}.json`;
}

export function isShippedLocale(state: FillState, locale: string): boolean {
  return shippedPaths(state).has(coreMessagePath(locale));
}

function registeredFeatures(state: FillState): string[] {
  const manifests = [
    ...Object.values(state.modules),
    ...Object.values(state.projectModules),
  ].map((entry) => entry.manifest);
  const names = manifests.flatMap((manifest) =>
    manifest.files
      .map(featureNameFromGlob)
      .filter((name): name is string => name !== undefined),
  );
  return [...new Set(names)];
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readIfExists(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  });
}

export async function localeMessageFiles(
  projectDir: string,
  state: FillState,
  locale: string,
  overrides: SourceOverrides = new Map(),
): Promise<LocaleMessageFile[]> {
  const shipped = shippedPaths(state);
  const pairs = [
    { path: coreMessagePath(locale), source: coreMessagePath(SOURCE_LOCALE) },
  ];
  for (const feature of registeredFeatures(state)) {
    const source = featureMessagePath(feature, SOURCE_LOCALE);
    if (overrides.has(source) || (await exists(join(projectDir, source)))) {
      pairs.push({ path: featureMessagePath(feature, locale), source });
    }
  }
  return pairs.map((pair) => ({ ...pair, shipped: shipped.has(pair.path) }));
}

function parseMessages(raw: string, path: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${path} is not valid JSON: ${reason}`);
  }
}

function parseTargetMessages(raw: string, path: string): MessageTree {
  const messages = parseMessages(raw, path);
  if (!isTree(messages)) {
    throw new Error(`${path} must be a JSON object`);
  }
  return messages;
}

export type PlannedWrite = {
  path: string;
  content: string | null;
  report: string[];
  preview: string[];
};

function fullList(keys: readonly string[]): string {
  return keys.join(", ");
}

function keyLines(
  label: string,
  keys: readonly string[],
  list: (keys: readonly string[]) => string,
): string[] {
  return keys.length === 0 ? [] : [`${label}: ${list(keys)}`];
}

async function planFill(
  projectDir: string,
  file: LocaleMessageFile,
  overrides: SourceOverrides,
): Promise<PlannedWrite | null> {
  const previousSource = await readIfExists(join(projectDir, file.source));
  const source = overrides.get(file.source) ?? previousSource;
  if (source === null) {
    throw new Error(
      `Missing ${file.source}: the English messages are the source for other locales`,
    );
  }
  const sourceMessages = parseMessages(source, file.source);
  const current = await readIfExists(join(projectDir, file.path));
  if (current === null) {
    return {
      path: file.path,
      content: source,
      report: [`created ${file.path}: translate the whole file`],
      preview: [`would create ${file.path}`],
    };
  }
  const { messages, filled, stale } = fillMessages(
    sourceMessages,
    parseTargetMessages(current, file.path),
    previousSource === null
      ? undefined
      : parseMessages(previousSource, file.source),
  );
  if (filled.length === 0 && stale.length === 0) {
    return null;
  }
  const noun = filled.length === 1 ? "key" : "keys";
  return {
    path: file.path,
    content:
      filled.length === 0 ? null : `${JSON.stringify(messages, null, 2)}\n`,
    report: [
      ...keyLines(
        `filled ${filled.length} ${noun} in ${file.path}`,
        filled,
        shortList,
      ),
      ...keyLines(`old English in ${file.path}`, stale, shortList),
    ],
    preview: [
      ...keyLines(
        `would fill ${filled.length} ${noun} in ${file.path}`,
        filled,
        fullList,
      ),
      ...keyLines(`old English in ${file.path}`, stale, fullList),
    ],
  };
}

export async function planLocaleFill(
  projectDir: string,
  state: FillState,
  locale: string,
  overrides: SourceOverrides = new Map(),
): Promise<PlannedWrite[]> {
  const files = await localeMessageFiles(projectDir, state, locale, overrides);
  const planned: PlannedWrite[] = [];
  for (const file of files) {
    if (file.shipped || file.path === file.source) {
      continue;
    }
    const write = await planFill(projectDir, file, overrides);
    if (write !== null) {
      planned.push(write);
    }
  }
  return planned;
}

export async function applyLocaleFill(
  projectDir: string,
  planned: readonly PlannedWrite[],
): Promise<string[]> {
  for (const { path, content } of planned) {
    if (content === null) {
      continue;
    }
    const target = join(projectDir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return planned.flatMap(({ report }) => report);
}

export async function fillLocale(
  projectDir: string,
  state: FillState,
  locale: string,
): Promise<string[]> {
  return applyLocaleFill(
    projectDir,
    await planLocaleFill(projectDir, state, locale),
  );
}
