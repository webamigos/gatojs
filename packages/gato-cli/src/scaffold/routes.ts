import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { featureNameFromGlob } from "../manifest/feature-glob.js";
import { readRoutePrefixes } from "./module-file.js";
import { holdsOnlyTests } from "./paths.js";
import type { ProjectFacts } from "./types.js";

const LOCALE_ROUTES = "src/app/[locale]";
const ROUTE_GROUP_START = "(";

function routeOf(relativePath: string): string {
  return join(
    ...relativePath
      .split(sep)
      .filter((segment) => !segment.startsWith(ROUTE_GROUP_START)),
  );
}

async function existingRouteDirectory(
  projectDir: string,
  feature: string,
): Promise<string | null> {
  const root = join(projectDir, LOCALE_ROUTES);
  if (!existsSync(root)) {
    return null;
  }
  const entries = await readdir(root, { recursive: true });
  const directories = entries
    .filter((entry) => routeOf(entry) === feature)
    .map((entry) => `${LOCALE_ROUTES}/${entry.split(sep).join("/")}`);
  for (const directory of directories) {
    if (!(await holdsOnlyTests(projectDir, directory))) {
      return directory;
    }
  }
  return null;
}

async function moduleUsingRoute(
  facts: ProjectFacts,
  feature: string,
): Promise<string | null> {
  const declared = { ...facts.state.modules, ...facts.state.projectModules };
  for (const [module, entry] of Object.entries(declared)) {
    const names = entry.manifest.files.flatMap(
      (glob) => featureNameFromGlob(glob) ?? [],
    );
    for (const name of names) {
      const modulePath = join(
        facts.projectDir,
        `src/features/${name}/module.ts`,
      );
      if (!existsSync(modulePath)) {
        continue;
      }
      const prefixes = readRoutePrefixes(await readFile(modulePath, "utf8"));
      if (prefixes?.some((prefix) => prefix.split("/")[1] === feature)) {
        return module;
      }
    }
  }
  return null;
}

export async function routeProblem(
  facts: ProjectFacts,
  feature: string,
): Promise<string | null> {
  const directory = await existingRouteDirectory(facts.projectDir, feature);
  if (directory !== null) {
    return `Route /${feature} already exists: ${directory}`;
  }
  const module = await moduleUsingRoute(facts, feature);
  return module === null
    ? null
    : `Route /${feature} is already used by module ${module}`;
}
