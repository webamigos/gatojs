import { GATO_COMMAND } from "../../cli.js";
import { GATO_STATE_PATH, renderState } from "../../manifest/state.js";
import { topLevelNames } from "../identifiers.js";
import {
  addCommandKey,
  addPermissions,
  addRequirement,
  type ExistingPermission,
  existingPermissions,
  readRoutePrefixes,
} from "../module-file.js";
import { existingFeatureNameProblem, kebabNameProblem } from "../names.js";
import { addStatusFields, type PrismaModelBlock } from "../prisma-models.js";
import { editKeepingLineEnds, type FileEdit } from "../source-text.js";
import { addManifestEntries } from "../state-edit.js";
import { commandExportName } from "../templates/command.js";
import { addTransitionEvent } from "../templates/events.js";
import { addCatalogEntries } from "../templates/extension-points.js";
import { addMessages } from "../templates/i18n.js";
import { modelKebab } from "../templates/prisma-model.js";
import {
  definitionTemplate,
  registrationEntry,
  registrationImports,
  registrationsTemplate,
  transitionCommandTemplate,
  wiringTestTemplate,
  workflowCatalog,
  workflowMessages,
  type WorkflowNames,
  workflowNames,
  workflowPermissions,
} from "../templates/workflow.js";
import type {
  ProjectFacts,
  ScaffoldKind,
  ScaffoldPlan,
  ScaffoldRefusal,
  SkippedEntry,
  TranslateEntry,
} from "../types.js";
import { readWorkflowDefinitions } from "../workflow-definitions.js";
import { addWorkflow } from "../workflows-file.js";
import {
  bindModel,
  type FileChanges,
  fileChange,
  isolationTestHint,
  mergeChanges,
  readOptional,
  readOptionalJson,
} from "./data-access.js";

const WORKFLOWS_MODULE = "workflows";
const SOURCE_LOCALE = "en";
const UUID_COLUMN = /@db\.Uuid\b|@default\(uuid\(/;

type Paths = {
  module: string;
  definition: string;
  command: string;
  registrations: string;
  wiringTest: string;
};

function pathsOf({ feature, name, command }: WorkflowNames): Paths {
  const featureDir = `src/features/${feature}`;
  return {
    module: `${featureDir}/module.ts`,
    definition: `${featureDir}/${name}-workflow.ts`,
    command: `${featureDir}/services/commands/${command}-command.ts`,
    registrations: `${featureDir}/workflows.ts`,
    wiringTest: `${featureDir}/__tests__/${name}-workflow.test.ts`,
  };
}

function clashProblem(
  { name }: WorkflowNames,
  model: string,
  sources: readonly string[],
): string | null {
  const taken = sources
    .map(topLevelNames)
    .flatMap((names) =>
      names.filter((used, index) => names.indexOf(used) !== index),
    )[0];
  return taken === undefined
    ? null
    : `Workflow name "${name}" clashes with ${taken}, which already has a meaning in the generated code; choose another name such as ${modelKebab(model)}-approval`;
}

async function bindWorkflowModel(
  facts: ProjectFacts,
  feature: string,
  requested: string | undefined,
): Promise<{ block: PrismaModelBlock } | { problem: string }> {
  const binding = await bindModel(facts.projectDir, {
    feature,
    requested,
    noModelProblem: `Feature ${feature} has no model; run: ${GATO_COMMAND} new model ${feature} <Name>`,
  });
  if ("problem" in binding) {
    return binding;
  }
  const { block } = binding;
  const isText = (column: string) =>
    block.fields.some(({ name, type }) => name === column && type === "String");
  if (!isText("organizationId")) {
    return {
      problem: `Model ${block.name} needs a required organizationId String; a workflow works only on records of one organization`,
    };
  }
  const holdsUuid = block.fields.some(
    ({ name, attributes }) => name === "id" && UUID_COLUMN.test(attributes),
  );
  return isText("id") && holdsUuid
    ? binding
    : {
        problem: `Model ${block.name} needs an id that is a UUID, such as id String @id @default(uuid(7)) @db.Uuid; the history of a workflow stores it`,
      };
}

async function definitionProblem(
  projectDir: string,
  { feature, name, constant }: WorkflowNames,
  model: string,
): Promise<string | null> {
  const definitions = await readWorkflowDefinitions(projectDir);
  const sameModel = definitions.find(({ models }) => models.includes(model));
  if (sameModel !== undefined) {
    return `Model ${model} already has a workflow in ${sameModel.path}; add statuses and transitions there. A second one has its own permissions and its own history, so a person refused by one could approve through the other. If you need both, write the second by hand, with where in both registrations and refuse in the transitions, because where narrows only the lists`;
  }
  const sameConstant = definitions.find(
    (definition) =>
      definition.constant === constant &&
      definition.path.startsWith(`src/features/${feature}/`),
  );
  return sameConstant === undefined
    ? null
    : `Workflow name "${name}" gives the constant ${constant}, which ${sameConstant.path} already has; choose another name`;
}

function editModule(
  source: string,
  names: WorkflowNames,
  path: string,
): { next: string; problems: string[] } {
  const steps: [part: string, edit: (current: string) => FileEdit][] = [
    ["requires", (current) => addRequirement(current, WORKFLOWS_MODULE)],
    [
      "commands",
      (current) => addCommandKey(current, `${names.feature}.${names.command}`),
    ],
    [
      "permissions",
      (current) => addPermissions(current, workflowPermissions(names)),
    ],
  ];
  const problems: string[] = [];
  let next = source;
  for (const [part, edit] of steps) {
    const result = edit(next);
    if ("problem" in result) {
      problems.push(`Cannot edit ${part} in ${path}; ${result.problem}`);
    } else {
      next = result.next;
    }
  }
  return { next, problems };
}

function jsonChange(
  path: string,
  previous: string | null,
  next: string,
): FileChanges {
  const edited = editKeepingLineEnds(previous ?? "", () => ({ next }));
  return fileChange(path, previous, "next" in edited ? edited.next : next);
}

function keptPermissions(
  path: string,
  existing: readonly ExistingPermission[],
): SkippedEntry[] {
  return existing.map(({ key, roles }) => ({
    path,
    reason: `permission ${key} already exists: kept its default roles ${roles === null ? "as they are written there" : roles.join(", ")}`,
  }));
}

function newKeys(
  previous: Record<string, unknown>,
  messages: Record<string, string | Record<string, string>>,
): string[] {
  return Object.entries(messages).flatMap(([key, text]) => {
    if (typeof text === "string") {
      return Object.hasOwn(previous, key) ? [] : [key];
    }
    const group = previous[key] as Record<string, string> | undefined;
    return newKeys(group ?? {}, text).map((nested) => `${key}.${nested}`);
  });
}

async function localeChanges(
  facts: ProjectFacts,
  names: WorkflowNames,
): Promise<{
  changes: FileChanges[];
  skipped: SkippedEntry[];
  toTranslate: TranslateEntry[];
}> {
  const messages = workflowMessages(names);
  const changes: FileChanges[] = [];
  const skipped: SkippedEntry[] = [];
  const toTranslate: TranslateEntry[] = [];
  for (const locale of facts.state.locales) {
    const path = `src/features/${names.feature}/i18n/${locale}.json`;
    const previous = await readOptionalJson(facts.projectDir, path);
    const added = addMessages(previous, path, messages);
    changes.push(jsonChange(path, previous, added.next));
    skipped.push(...added.skipped);
    if (locale !== SOURCE_LOCALE) {
      const keys = newKeys(JSON.parse(previous ?? "{}"), messages);
      toTranslate.push({ path, keys });
    }
  }
  return { changes, skipped, toTranslate };
}

async function stateChange(
  facts: ProjectFacts,
  feature: string,
): Promise<FileChanges> {
  const { requires } = facts.state.projectModules[feature].manifest;
  const previous = await readOptional(facts.projectDir, GATO_STATE_PATH);
  if (requires.includes(WORKFLOWS_MODULE)) {
    return { creates: [], edits: [] };
  }
  return fileChange(
    GATO_STATE_PATH,
    previous,
    renderState(
      addManifestEntries(facts.state, feature, {
        requires: [WORKFLOWS_MODULE],
      }),
    ),
  );
}

function nextSteps(input: {
  names: WorkflowNames;
  paths: Paths;
  model: string;
  migrates: boolean;
}): string[] {
  const { names, paths, model, migrates } = input;
  const { feature, name, constant } = names;
  return [
    ...(migrates
      ? [
          `npx prisma migrate dev --name add-${name}-workflow`,
          "npm run db:generate",
        ]
      : []),
    `In each command that creates ${model}, also for imported records: put the insert in a transaction (prisma.$transaction), then in it: await startWorkflow(tx, ${constant}, context, id), from @/features/workflows/api; pass { tx } to emit`,
    `In the command that deletes ${model}, in one transaction, after the delete: await deleteStatusHistory(tx, ${constant}, context, id), from @/features/workflows/api; pass { tx } to emit`,
    `Anyone with ${names.decidePermission} can decide on their own record, and anyone with ${names.submitPermission} can withdraw the record of another person; to stop that, give ${model} a field for its author, such as createdById, and add refuse to these transitions in ${paths.definition}`,
    `Set the label and the link of a record in describe in ${paths.registrations}; until then the label is the id`,
    `Show the status and its buttons on a page with StatusBadge and TransitionActions: skill gato-new-module, "A record with a status"`,
    `Once per project, link the list of waiting records: add { id: "${feature}.waiting", href: "/waiting", labelKey: "waiting", icon: "inbox", order: 110 } to nav in ${paths.module}, the text "waiting" to each i18n file and "${feature}.waiting": { "stability": "experimental", "description": "Link to the records that wait for me" } under nav in extension-points.json; then run: ${GATO_COMMAND} generate`,
    "npm run verify",
  ];
}

async function planWorkflow(
  facts: ProjectFacts,
  names: WorkflowNames,
  requestedModel: string | undefined,
): Promise<ScaffoldPlan | ScaffoldRefusal> {
  const { projectDir } = facts;
  const { feature, name } = names;
  const paths = pathsOf(names);
  if ((await readOptional(projectDir, paths.definition)) !== null) {
    return {
      refused: [`Workflow ${name} already exists: ${paths.definition}`],
    };
  }
  const moduleSource = await readOptional(projectDir, paths.module);
  if (moduleSource === null) {
    return { refused: [`Module file not found: ${paths.module}`] };
  }
  const binding = await bindWorkflowModel(facts, feature, requestedModel);
  if ("problem" in binding) {
    return { refused: [binding.problem] };
  }
  const { name: model, file: schemaPath } = binding.block;
  const taken = await definitionProblem(projectDir, names, model);
  if (taken !== null) {
    return { refused: [taken] };
  }

  const [href = `/${feature}`] = readRoutePrefixes(moduleSource) ?? [];
  const entry = registrationEntry(names, href);
  const definition = definitionTemplate(names, model);
  const command = transitionCommandTemplate(names);
  const wiringTest = wiringTestTemplate(names);
  const registrations = registrationsTemplate(names, entry);

  const eventsPath = `src/features/${feature}/events.ts`;
  const previousSchema = (await readOptional(projectDir, schemaPath)) ?? "";
  const previousEvents = await readOptional(projectDir, eventsPath);
  const previousRegistrations = await readOptional(
    projectDir,
    paths.registrations,
  );
  const schema = addStatusFields(previousSchema, model);
  const events = addTransitionEvent(previousEvents, {
    path: eventsPath,
    name: names.event,
  });
  const registered =
    previousRegistrations === null
      ? { next: registrations }
      : addWorkflow(previousRegistrations, {
          path: paths.registrations,
          workflow: names.constant,
          entry,
          imports: registrationImports(names),
        });
  const moduleEdit = editModule(moduleSource, names, paths.module);
  const clash = clashProblem(names, model, [
    definition,
    command,
    registrations,
    wiringTest,
  ]);
  if (
    clash !== null ||
    "problem" in schema ||
    "problem" in events ||
    "problem" in registered ||
    moduleEdit.problems.length > 0
  ) {
    return {
      refused: [
        ...(clash === null ? [] : [clash]),
        ...[schema, events, registered].flatMap((edit) =>
          "problem" in edit ? [edit.problem] : [],
        ),
        ...moduleEdit.problems,
      ],
    };
  }

  const catalogPath = `src/features/${feature}/extension-points.json`;
  const previousCatalog = await readOptionalJson(projectDir, catalogPath);
  const locales = await localeChanges(facts, names);
  const exportName = commandExportName(names.command);
  const existing = existingPermissions(moduleSource, [
    names.submitPermission,
    names.decidePermission,
  ]);
  return {
    ...mergeChanges([
      fileChange(paths.definition, null, definition),
      fileChange(paths.command, null, command),
      fileChange(paths.registrations, previousRegistrations, registered.next),
      fileChange(eventsPath, previousEvents, events.next),
      fileChange(paths.wiringTest, null, wiringTest),
      fileChange(paths.module, moduleSource, moduleEdit.next),
      jsonChange(
        catalogPath,
        previousCatalog,
        addCatalogEntries(previousCatalog, workflowCatalog(names, existing)),
      ),
      ...locales.changes,
      fileChange(schemaPath, previousSchema, schema.next),
      await stateChange(facts, feature),
    ]),
    problems: [],
    skipped: [...keptPermissions(paths.module, existing), ...locales.skipped],
    toTranslate: locales.toTranslate,
    nextSteps: nextSteps({
      names,
      paths,
      model,
      migrates: schema.next !== previousSchema,
    }),
    tests: [
      isolationTestHint(feature, exportName),
      {
        kind: "unit",
        path: `src/features/${feature}/services/commands/__tests__/${names.command}-command.test.ts`,
        subjects: [exportName],
      },
    ],
    generate: true,
    wiringTest: paths.wiringTest,
  };
}

export const workflowKind: ScaffoldKind = {
  name: "workflow",
  usage: "workflow <feature> <name> [--model <Name>]",
  positionals: ["feature", "name"],
  options: { model: { type: "string" } },
  async plan({ facts, positionals, values }) {
    const [feature, name] = positionals;
    const problems = [
      await existingFeatureNameProblem(feature, facts),
      kebabNameProblem("Workflow", name),
      Object.hasOwn(facts.state.modules, WORKFLOWS_MODULE)
        ? null
        : `Module ${WORKFLOWS_MODULE} is not installed; run: ${GATO_COMMAND} add ${WORKFLOWS_MODULE}`,
    ].filter((problem) => problem !== null);
    return problems.length > 0
      ? { refused: problems }
      : planWorkflow(
          facts,
          workflowNames(feature, name),
          values.model as string | undefined,
        );
  },
};
