import { GATO_COMMAND } from "../../cli.js";
import { GATO_STATE_PATH, renderState } from "../../manifest/state.js";
import { topLevelNames } from "../identifiers.js";
import {
  addCommandKey,
  addPermissions,
  addRequirement,
  readRoutePrefixes,
} from "../module-file.js";
import { existingFeatureNameProblem, kebabNameProblem } from "../names.js";
import { addStatusFields, type PrismaModelBlock } from "../prisma-models.js";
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

type Paths = {
  module: string;
  definition: string;
  command: string;
  registrations: string;
  wiringTest: string;
};

type Edit = { next: string } | { problem: string };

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
  return block.fields.some(
    ({ name, type }) => name === "organizationId" && type === "String",
  )
    ? binding
    : {
        problem: `Model ${block.name} needs a required organizationId String; a workflow works only on records of one organization`,
      };
}

function editModule(
  source: string,
  names: WorkflowNames,
  path: string,
): { next: string; problems: string[] } {
  const steps: [part: string, edit: (current: string) => Edit][] = [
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
    changes.push(fileChange(path, previous, added.next));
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
    `In each command that creates ${model}, after the insert and with the same tx: await startWorkflow(tx, ${constant}, context, id)`,
    `In the command that deletes ${model}, after the delete and with the same tx: await deleteStatusHistory(tx, ${constant}, context, id)`,
    `Anyone with ${names.decidePermission} can decide on their own record; to stop that, add refuse to approve and reject in ${paths.definition}`,
    `Set the label and the link of a record in describe in ${paths.registrations}; until then the label is the id`,
    `Show the status and its buttons on a page with StatusBadge and TransitionActions: skill gato-new-module, "A record with a status"`,
    `Once per project, link the list of waiting records: add { id: "${feature}.waiting", href: "/waiting", labelKey: "waiting", icon: "inbox", order: 110 } to nav in ${paths.module}, the text "waiting" to each i18n file and "${feature}.waiting" under nav in extension-points.json`,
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
  return {
    ...mergeChanges([
      fileChange(paths.definition, null, definition),
      fileChange(paths.command, null, command),
      fileChange(paths.registrations, previousRegistrations, registered.next),
      fileChange(eventsPath, previousEvents, events.next),
      fileChange(paths.wiringTest, null, wiringTest),
      fileChange(paths.module, moduleSource, moduleEdit.next),
      fileChange(
        catalogPath,
        previousCatalog,
        addCatalogEntries(previousCatalog, workflowCatalog(names)),
      ),
      ...locales.changes,
      fileChange(schemaPath, previousSchema, schema.next),
      await stateChange(facts, feature),
    ]),
    problems: [],
    skipped: locales.skipped,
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
