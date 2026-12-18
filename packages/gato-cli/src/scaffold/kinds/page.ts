import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GATO_STATE_PATH, renderState } from "../../manifest/state.js";
import { readRoutePrefixes } from "../module-file.js";
import {
  camelCase,
  displayName,
  existingFeatureNameProblem,
  kebabNameProblem,
  pagePathProblem,
} from "../names.js";
import { detectQuery } from "../query-file.js";
import { addManifestEntries } from "../state-edit.js";
import { addMessages } from "../templates/i18n.js";
import {
  pageComponentName,
  pageHeadingKey,
  pageTemplate,
  safeLocalName,
} from "../templates/page.js";
import { readOptional, readOptionalJson } from "./data-access.js";
import type {
  PlannedCreate,
  PlannedEdit,
  ProjectFacts,
  ScaffoldKind,
  ScaffoldPlan,
  ScaffoldRefusal,
  SkippedEntry,
  TranslateEntry,
} from "../types.js";

const SOURCE_LOCALE = "en";
const PAGES_ROOT = "src/app/[locale]/(app)";
const ENDS_WITH_PARAM = /\/\[[^/]+\]$/;
const QUERY_VERB = /^[a-z]+-/;
const GET_FALLBACK = "item";
const LIST_FALLBACK = "row";

type PageQuery = NonNullable<Parameters<typeof pageTemplate>[0]["query"]>;

function insidePrefix(path: string, prefix: string): boolean {
  const base = prefix.slice(1);
  return path === base || path.startsWith(`${base}/`);
}

function prefixProblem(
  feature: string,
  path: string,
  prefixes: string[] | null,
): string | null {
  const modulePath = `src/features/${feature}/module.ts`;
  if (prefixes === null) {
    return `Cannot read routePrefixes in ${modulePath}; keep it a plain array of strings`;
  }
  return prefixes.some((prefix) => insidePrefix(path, prefix))
    ? null
    : `Page path "${path}" is outside the routes of feature ${feature} (${prefixes.join(", ")})`;
}

async function loadQuery(
  facts: ProjectFacts,
  feature: string,
  name: string,
  path: string,
): Promise<{ query: PageQuery } | { problem: string }> {
  const fileName = `${name}-query`;
  const exportName = camelCase(fileName);
  const queryPath = `src/features/${feature}/services/queries/${fileName}.ts`;
  const source = await readOptional(facts.projectDir, queryPath);
  if (source === null) {
    return { problem: `Query ${name} not found: ${queryPath}` };
  }
  const detected = detectQuery(source, exportName);
  if (detected === null) {
    return {
      problem: `Cannot read the signature of ${exportName} in ${queryPath}`,
    };
  }
  if (detected.kind === "get" && !ENDS_WITH_PARAM.test(path)) {
    return {
      problem: `Query ${name} takes an id; use a page path that ends with a [param] segment`,
    };
  }
  const noun = camelCase(name.replace(QUERY_VERB, ""));
  const segments = path.split("/");
  const itemName =
    detected.kind === "get"
      ? safeLocalName(noun, GET_FALLBACK, segments)
      : safeLocalName(noun.replace(/s$/, ""), LIST_FALLBACK, segments);
  return {
    query: { kind: detected.kind, exportName, fileName, itemName },
  };
}

async function messageFiles(
  facts: ProjectFacts,
  feature: string,
  headingKey: string,
  text: string,
): Promise<{
  creates: PlannedCreate[];
  edits: PlannedEdit[];
  skipped: SkippedEntry[];
  toTranslate: TranslateEntry[];
}> {
  const creates: PlannedCreate[] = [];
  const edits: PlannedEdit[] = [];
  const skipped: SkippedEntry[] = [];
  const toTranslate: TranslateEntry[] = [];
  for (const locale of facts.state.locales) {
    const path = `src/features/${feature}/i18n/${locale}.json`;
    const previous = await readOptionalJson(facts.projectDir, path);
    const added = addMessages(previous, path, { [headingKey]: text });
    skipped.push(...added.skipped);
    if (previous === null) {
      creates.push({ path, content: added.next });
    } else if (added.next !== previous) {
      edits.push({ path, previous, next: added.next });
    }
    if (locale !== SOURCE_LOCALE) {
      toTranslate.push({ path, keys: [headingKey] });
    }
  }
  return { creates, edits, skipped, toTranslate };
}

async function stateEdit(
  facts: ProjectFacts,
  feature: string,
  glob: string,
): Promise<PlannedEdit | null> {
  if (facts.state.projectModules[feature].manifest.files.includes(glob)) {
    return null;
  }
  const previous = await readFile(
    join(facts.projectDir, GATO_STATE_PATH),
    "utf8",
  );
  const next = renderState(
    addManifestEntries(facts.state, feature, { files: [glob] }),
  );
  return { path: GATO_STATE_PATH, previous, next };
}

async function planPage(
  facts: ProjectFacts,
  feature: string,
  path: string,
  queryName: string | undefined,
): Promise<ScaffoldPlan | ScaffoldRefusal> {
  const moduleSource = await readOptional(
    facts.projectDir,
    `src/features/${feature}/module.ts`,
  );
  if (moduleSource === null) {
    return {
      refused: [`Module file not found: src/features/${feature}/module.ts`],
    };
  }
  const prefixes = readRoutePrefixes(moduleSource);
  const outside = prefixProblem(feature, path, prefixes);
  if (outside !== null) {
    return { refused: [outside] };
  }
  const loaded =
    queryName === undefined
      ? { query: null }
      : await loadQuery(facts, feature, queryName, path);
  if ("problem" in loaded) {
    return { refused: [loaded.problem] };
  }
  const segments = path.split("/");
  const headingKey = pageHeadingKey(segments);
  const pageDir = `${PAGES_ROOT}/${path}`;
  const messages = await messageFiles(
    facts,
    feature,
    headingKey,
    displayName(feature),
  );
  const glob = `${PAGES_ROOT}/${segments[0]}/**`;
  const state = await stateEdit(facts, feature, glob);
  const component = pageComponentName(segments);
  return {
    creates: [
      {
        path: `${pageDir}/page.tsx`,
        content: pageTemplate({
          feature,
          segments,
          titleKey: headingKey,
          query: loaded.query,
        }),
      },
      ...messages.creates,
    ],
    edits: [...messages.edits, ...(state === null ? [] : [state])],
    problems: [],
    skipped: messages.skipped,
    toTranslate: messages.toTranslate,
    nextSteps: ["npm run verify"],
    tests: [
      {
        kind: "page",
        path: `${pageDir}/__tests__/page.test.tsx`,
        subjects: [component],
      },
    ],
    generate: state !== null,
  };
}

export const pageKind: ScaffoldKind = {
  name: "page",
  usage: "page <feature> <path> [--query <name>]",
  positionals: ["feature", "path"],
  options: { query: { type: "string" } },
  async plan({ facts, positionals, values }) {
    const [feature, path] = positionals;
    const queryName = values.query as string | undefined;
    const problems = [
      await existingFeatureNameProblem(feature, facts),
      pagePathProblem(path),
      queryName === undefined ? null : kebabNameProblem("Query", queryName),
    ].filter((problem) => problem !== null);
    if (problems.length > 0) {
      return { refused: problems };
    }
    return planPage(facts, feature, path, queryName);
  },
};
