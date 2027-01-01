import { existsSync } from "node:fs";
import { join } from "node:path";
import { GATO_COMMAND } from "../cli.js";
import { featureNameFromGlob } from "../manifest/feature-glob.js";
import { holdsOnlyTests } from "./paths.js";
import { routeProblem } from "./routes.js";
import type { CommandKindName } from "./templates/command.js";
import { modelKebab } from "./templates/prisma-model.js";
import type { ProjectFacts } from "./types.js";

export const KEBAB_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const MODEL_NAME = /^[A-Z][A-Za-z0-9]{1,49}$/;

const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 50;
const RESERVED_FEATURE_NAMES = ["app", "e2e"];
const RESERVED_PARAM = "locale";
const PAGE_SEGMENT = /^([a-z0-9]+(-[a-z0-9]+)*|\[[a-z][A-Za-z0-9]*\])$/;
const KEBAB_RULE =
  "use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters";

function isKebabName(name: string): boolean {
  return (
    KEBAB_NAME.test(name) &&
    name.length >= MIN_NAME_LENGTH &&
    name.length <= MAX_NAME_LENGTH
  );
}

function owningGatoModule(name: string, facts: ProjectFacts): string | null {
  for (const [key, entry] of Object.entries(facts.state.modules)) {
    const features = entry.manifest.files.map(featureNameFromGlob);
    if (key === name || features.includes(name)) {
      return key;
    }
  }
  return null;
}

async function newFeatureProblem(
  name: string,
  facts: ProjectFacts,
): Promise<string | null> {
  if (RESERVED_FEATURE_NAMES.includes(name)) {
    return `Feature name "${name}" is reserved`;
  }
  const owner = owningGatoModule(name, facts);
  if (owner !== null) {
    return `Feature name "${name}" belongs to the GatoJS module ${owner}`;
  }
  if (Object.hasOwn(facts.state.projectModules, name)) {
    return `Feature ${name} already exists in projectModules`;
  }
  const folder = `src/features/${name}`;
  if (
    existsSync(join(facts.projectDir, folder)) &&
    !(await holdsOnlyTests(facts.projectDir, folder))
  ) {
    return `Folder ${folder} already exists`;
  }
  return routeProblem(facts, name);
}

export async function newFeatureNameProblem(
  name: string,
  facts: ProjectFacts,
): Promise<string | null> {
  return isKebabName(name)
    ? newFeatureProblem(name, facts)
    : `Feature name "${name}": ${KEBAB_RULE}`;
}

export async function existingFeatureNameProblem(
  name: string,
  facts: ProjectFacts,
): Promise<string | null> {
  if (!isKebabName(name)) {
    return `Feature name "${name}": ${KEBAB_RULE}`;
  }
  if (Object.hasOwn(facts.state.projectModules, name)) {
    return null;
  }
  return `Feature ${name} is not a project feature; run: ${GATO_COMMAND} new feature ${name}`;
}

export function featureNameProblem(
  name: string,
  facts: ProjectFacts,
  mode: "new" | "existing",
): Promise<string | null> {
  return mode === "new"
    ? newFeatureNameProblem(name, facts)
    : existingFeatureNameProblem(name, facts);
}

export function kebabNameProblem(
  label: "Command" | "Query" | "Tool" | "Workflow",
  name: string,
): string | null {
  return isKebabName(name) ? null : `${label} name "${name}": ${KEBAB_RULE}`;
}

export function modelNameProblem(name: string): string | null {
  return MODEL_NAME.test(name)
    ? null
    : `Model name "${name}": start with a capital letter, then letters and digits, 2 to 50 characters`;
}

function paramProblem(params: readonly string[]): string | null {
  if (params.includes(RESERVED_PARAM)) {
    return `the param name ${RESERVED_PARAM} is reserved`;
  }
  const repeated = params.find(
    (param, index) => params.indexOf(param) !== index,
  );
  return repeated === undefined ? null : `the param ${repeated} appears twice`;
}

export function pagePathProblem(path: string): string | null {
  const segments = path.split("/");
  if (!segments.every((segment) => PAGE_SEGMENT.test(segment))) {
    return `Page path "${path}": use segments of lowercase letters, digits and hyphens, or [param]`;
  }
  const params = segments
    .filter((segment) => segment.startsWith("["))
    .map((segment) => segment.slice(1, -1));
  const problem = paramProblem(params);
  return problem === null ? null : `Page path "${path}": ${problem}`;
}

const EVENT_PARTICIPLES = {
  create: "created",
  update: "updated",
  delete: "deleted",
  archive: "archived",
  restore: "restored",
} as const;

export function modelEventName(
  feature: string,
  kind: keyof typeof EVENT_PARTICIPLES,
  model: string,
): string {
  const subject = modelKebab(model);
  const participle = EVENT_PARTICIPLES[kind];
  return [subject, `${subject}s`, `${subject}es`].includes(feature)
    ? `${feature}.${participle}`
    : `${feature}.${subject}-${participle}`;
}

export function commandEventName(input: {
  feature: string;
  kind: CommandKindName;
  model: string | null;
  event: string | undefined;
}): string | null {
  const { feature, kind, model, event } = input;
  if (event !== undefined) {
    return event;
  }
  return kind === "custom" || model === null
    ? null
    : modelEventName(feature, kind, model);
}

export function eventNameProblem(
  feature: string,
  event: string,
): string | null {
  const prefix = `${feature}.`;
  if (!event.startsWith(prefix)) {
    return `Event "${event}" must start with "${prefix}"`;
  }
  return KEBAB_NAME.test(event.slice(prefix.length))
    ? null
    : `Event "${event}" must be kebab case after "${prefix}"`;
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function camelCase(kebab: string): string {
  const [first, ...rest] = kebab.split("-");
  return [first, ...rest.map(capitalize)].join("");
}

export function pascalCase(kebab: string): string {
  return kebab.split("-").map(capitalize).join("");
}

export function displayName(kebab: string): string {
  return capitalize(kebab.replaceAll("-", " "));
}
