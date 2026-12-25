import type { Metafile } from "esbuild";
import { isReactEmailPath } from "../../../shared/lib/mail/react-email-paths";

export interface BundleViolation {
  moduleFile: string;
  what: string;
  chain: string[];
}

export interface BundleCheckOptions {
  useClientFiles?: ReadonlySet<string>;
}

type MetafileImport = Metafile["inputs"][string]["imports"][number];

const STUBS_DIRECTORY = "src/features/jobs/worker/stubs/";
const WORKER_DIRECTORY = "src/features/jobs/worker/";
const REACT_EMAIL_DIRECTORIES =
  "src/app/emails/, src/features/<module>/emails/ or src/shared/lib/mail/";
const FEATURE_FILE = /^src\/features\/[^/]+\//;
const REACT_FAMILY =
  /^(react|react-dom|@react-email\/[^/]+)(\/|$)|^node_modules\/(react|react-dom|scheduler|@react-email\/[^/]+)\//;
const REACT_DOM_CLIENT =
  /^react-dom\/client(\/|$)|^node_modules\/react-dom\/client\b/;
const NEXT_INTL = /^next-intl(\/|$)|^node_modules\/next-intl\//;
const NEXT = /^next(\/|$)|^node_modules\/next\//;
const REACT_IMPORTERS =
  /^node_modules\/(react|react-dom|scheduler|@react-email\/[^/]+)\//;
const CLIENT_REGISTRIES = new Set([
  "src/modules.generated.ts",
  "src/modules.client.generated.ts",
  "src/nav-icons.generated.ts",
]);
const RULE =
  "subscribers, audit sinks, command hooks, setup.ts, auth.ts and jobs run in the worker and must not import React or Next, except in src/app/emails/, src/features/<module>/emails/ and src/shared/lib/mail/ (https://docs.gatojs.com/modules/jobs)";

function specifierOf(edge: MetafileImport): string {
  return edge.original ?? edge.path;
}

function labelOf(edge: MetafileImport): string {
  return edge.path.startsWith("node_modules/") ? specifierOf(edge) : edge.path;
}

function matches(pattern: RegExp, edge: MetafileImport): boolean {
  return pattern.test(specifierOf(edge)) || pattern.test(edge.path);
}

const MAIL_RENDERER =
  /^@react-email\/render$|^node_modules\/@react-email\/render\//;

function mayImportReact(importer: string): boolean {
  return isReactEmailPath(importer) || REACT_IMPORTERS.test(importer);
}

function edgeProblem(
  importer: string,
  edge: MetafileImport,
): string | undefined {
  if (edge.path.startsWith(STUBS_DIRECTORY)) {
    return undefined;
  }
  if (CLIENT_REGISTRIES.has(edge.path)) {
    return edge.path;
  }
  if (matches(REACT_DOM_CLIENT, edge)) {
    return "react-dom/client";
  }
  if (matches(NEXT_INTL, edge)) {
    return "next-intl";
  }
  if (matches(NEXT, edge)) {
    return "Next";
  }
  if (
    matches(REACT_FAMILY, edge) &&
    !matches(MAIL_RENDERER, edge) &&
    !mayImportReact(importer)
  ) {
    return "React";
  }
  return undefined;
}

function nodeProblem(
  path: string,
  options: BundleCheckOptions,
): string | undefined {
  if (options.useClientFiles?.has(path) === true) {
    return 'a "use client" file';
  }
  if (/\.(tsx|jsx)$/.test(path) && !isReactEmailPath(path)) {
    return `a ${path.slice(path.lastIndexOf("."))} file outside ${REACT_EMAIL_DIRECTORIES}`;
  }
  return undefined;
}

function entryPaths(metafile: Metafile): string[] {
  return Object.values(metafile.outputs).flatMap((output) =>
    output.entryPoint === undefined ? [] : [output.entryPoint],
  );
}

function shortestPaths(metafile: Metafile): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const queue = entryPaths(metafile);
  for (const entry of queue) {
    paths.set(entry, [entry]);
  }
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index] as string;
    const trail = paths.get(current) as string[];
    for (const edge of metafile.inputs[current]?.imports ?? []) {
      if (!paths.has(edge.path)) {
        paths.set(edge.path, [...trail, edge.path]);
        queue.push(edge.path);
      }
    }
  }
  return paths;
}

function moduleFileOf(trail: readonly string[]): string {
  const found = trail.find(
    (file) => FEATURE_FILE.test(file) && !file.startsWith(WORKER_DIRECTORY),
  );
  return found ?? (trail.at(-1) as string);
}

function violation(
  trail: readonly string[],
  what: string,
  tail?: string,
): BundleViolation {
  const moduleFile = moduleFileOf(trail);
  const afterModule = trail.slice(trail.indexOf(moduleFile) + 1);
  const chain = tail === undefined ? afterModule : [...afterModule, tail];
  return { moduleFile, what, chain: chain.length > 0 ? chain : [moduleFile] };
}

function uniqueViolations(
  violations: readonly BundleViolation[],
): BundleViolation[] {
  const seen = new Set<string>();
  return violations.filter((entry) => {
    const key = JSON.stringify(entry);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function checkWorkerMetafile(
  metafile: Metafile,
  options: BundleCheckOptions = {},
): BundleViolation[] {
  const violations: BundleViolation[] = [];
  for (const [file, trail] of shortestPaths(metafile)) {
    const problem = nodeProblem(file, options);
    if (problem !== undefined) {
      violations.push(violation(trail, problem));
    }
    for (const edge of metafile.inputs[file]?.imports ?? []) {
      const edgeIssue = edgeProblem(file, edge);
      if (edgeIssue !== undefined) {
        violations.push(violation(trail, edgeIssue, labelOf(edge)));
      }
    }
  }
  return uniqueViolations(violations);
}

export function formatBundleViolations(
  violations: readonly BundleViolation[],
): string {
  const blocks = violations.flatMap((entry) => [
    `worker bundle: ${entry.moduleFile} imports ${entry.what}`,
    `  via ${entry.chain.join(" → ")}`,
  ]);
  return [...blocks, RULE].join("\n");
}
