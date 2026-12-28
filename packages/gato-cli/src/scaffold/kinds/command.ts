import { GATO_COMMAND } from "../../cli.js";
import { MAX_DESCRIPTION_LENGTH } from "../../generate/extension-points.js";
import { addCommandKey, commandKeyProblem } from "../module-file.js";
import {
  commandEventName,
  displayName,
  eventNameProblem,
  existingFeatureNameProblem,
  kebabNameProblem,
} from "../names.js";
import {
  hasArchiveFilter,
  isArchivable,
  type PrismaModelBlock,
  requiredColumns,
} from "../prisma-models.js";
import {
  ARCHIVE_EVENT_IMPORT,
  archiveButtonStep,
  archiveCommandTemplate,
  type ArchiveKindName,
  type ArchiveReason,
} from "../templates/archive.js";
import {
  type CommandKindName,
  commandExportName,
  commandSchemaName,
  commandTemplate,
  eventIdField,
  type RowCommandKindName,
} from "../templates/command.js";
import { addInputSchema } from "../templates/contracts.js";
import { addEventSchema } from "../templates/events.js";
import { addCatalogEntries } from "../templates/extension-points.js";
import { addMessages } from "../templates/i18n.js";
import { modelKebab } from "../templates/prisma-model.js";
import type {
  ProjectFacts,
  ScaffoldKind,
  SkippedEntry,
  TranslateEntry,
} from "../types.js";
import {
  type ArchiveDefinitionPlan,
  planArchiveDefinition,
  reasonOptionProblem,
} from "./archive-definition.js";
import {
  bindModel,
  type FileChanges,
  fileChange,
  isolationTestHint,
  kindProblem,
  mergeChanges,
  permissionProblem,
  readOptional,
  readOptionalJson,
} from "./data-access.js";

const COMMAND_KINDS: readonly CommandKindName[] = [
  "create",
  "update",
  "delete",
  "archive",
  "restore",
  "custom",
];
const SOURCE_LOCALE = "en";
const SHORTENED_ENDING = "...";

type RequestOptions = {
  feature: string;
  name: string;
  model: string | undefined;
  permission: string | undefined;
  event: string | undefined;
};

type RowCommandRequest = RequestOptions & { kind: RowCommandKindName };

type ArchiveCommandRequest = RequestOptions & {
  kind: ArchiveKindName;
  reason: ArchiveReason | undefined;
};

type CommandRequest = RowCommandRequest | ArchiveCommandRequest;

type CommandSource = {
  changes: FileChanges[];
  messages: Record<string, string>;
  nextSteps: string[];
};

type EventPlan = {
  name: string;
  description: string;
  path: string;
  change: FileChanges;
};

function isArchiveRequest(
  request: CommandRequest,
): request is ArchiveCommandRequest {
  return request.kind === "archive" || request.kind === "restore";
}

function failedMessage(name: string): Record<string, string> {
  return { [`${name}-failed`]: `Could not ${name.replaceAll("-", " ")}` };
}

function errorMessages(
  request: RowCommandRequest,
  model: string | null,
): Record<string, string> {
  const messages: Record<string, string> = {
    ...failedMessage(request.name),
    [`${request.name}-denied`]: "You do not have access to this action",
    [`${request.name}-invalid`]: "Check the entered data",
  };
  if (model !== null && request.kind !== "create") {
    messages[`${request.name}-not-found`] =
      `${displayName(modelKebab(model))} not found`;
  }
  return messages;
}

async function resolveModel(
  facts: ProjectFacts,
  request: CommandRequest,
): Promise<{ block: PrismaModelBlock | null } | { problem: string }> {
  if (request.kind === "custom") {
    return { block: null };
  }
  const binding = await bindModel(facts.projectDir, {
    feature: request.feature,
    requested: request.model,
    noModelProblem: `Feature ${request.feature} has no model; run: ${GATO_COMMAND} new model ${request.feature} <Name>, or use --kind custom`,
  });
  if ("problem" in binding) {
    return binding;
  }
  const { block, knownModels } = binding;
  if (isArchiveRequest(request) && !isArchivable(block)) {
    return {
      problem: `Model ${block.name} is not archivable; add archivedAt and archivedById to it`,
    };
  }
  const writesColumns = request.kind === "create" || request.kind === "update";
  const required = writesColumns ? requiredColumns(block, knownModels) : [];
  return required.length === 0
    ? { block }
    : {
        problem: `Model ${block.name} has required columns: ${required.join(", ")}. Use --kind custom, or write the command by hand`,
      };
}

function shortened(description: string): string {
  if (description.length <= MAX_DESCRIPTION_LENGTH) {
    return description;
  }
  const limit = MAX_DESCRIPTION_LENGTH - SHORTENED_ENDING.length;
  const lastSpace = description.lastIndexOf(" ", limit);
  return `${description.slice(0, lastSpace === -1 ? limit : lastSpace)}${SHORTENED_ENDING}`;
}

function eventDescription(
  feature: string,
  model: string | null,
  name: string,
): string {
  const subject = name.slice(feature.length + 1);
  return shortened(
    displayName(
      model === null || subject.includes("-")
        ? subject
        : `${modelKebab(model)}-${subject}`,
    ),
  );
}

async function planEvent(
  facts: ProjectFacts,
  request: CommandRequest,
  model: string | null,
): Promise<EventPlan | null | { problem: string }> {
  const { feature, kind } = request;
  const name = commandEventName({ feature, kind, model, event: request.event });
  if (name === null) {
    return null;
  }
  const nameProblem = eventNameProblem(feature, name);
  if (nameProblem !== null) {
    return { problem: nameProblem };
  }
  const path = `src/features/${feature}/events.ts`;
  const previous = await readOptional(facts.projectDir, path);
  const schema = addEventSchema(previous, {
    path,
    name,
    ...(isArchiveRequest(request)
      ? { shared: ARCHIVE_EVENT_IMPORT }
      : {
          fields: model === null ? {} : { [eventIdField(model)]: "z.string()" },
        }),
  });
  return "problem" in schema
    ? schema
    : {
        name,
        description: eventDescription(feature, model, name),
        path,
        change: fileChange(path, previous, schema.next),
      };
}

function commandsRefusal(modulePath: string, problem: string): string {
  return `Cannot edit commands in ${modulePath}; ${problem}`;
}

function problemOf(result: object | null): string | null {
  return result !== null && "problem" in result ? String(result.problem) : null;
}

function customEventAdvice(feature: string): string {
  return `If the command writes data, declare an event in src/features/${feature}/events.ts, list it in the command's events and call emit after the write. Without an event npm run verify fails.`;
}

function commandPath({ feature, name }: CommandRequest): string {
  return `src/features/${feature}/services/commands/${name}-command.ts`;
}

function archiveSource(
  request: ArchiveCommandRequest,
  definition: ArchiveDefinitionPlan,
  event: string,
): CommandSource {
  const { feature, name, kind } = request;
  const template = archiveCommandTemplate({
    feature,
    name,
    kind,
    model: definition.model,
    permission: request.permission ?? null,
    event,
  });
  return {
    changes: [
      fileChange(commandPath(request), null, template),
      definition.change,
    ],
    messages: failedMessage(name),
    nextSteps: [archiveButtonStep(kind, name, definition.reason)],
  };
}

async function rowSource(
  projectDir: string,
  request: RowCommandRequest,
  block: PrismaModelBlock | null,
  event: EventPlan | null,
): Promise<CommandSource> {
  const { feature, name, kind } = request;
  const model = block?.name ?? null;
  const schemasPath = `src/features/${feature}/contracts/${feature}.schemas.ts`;
  const previousSchemas = await readOptional(projectDir, schemasPath);
  const template = commandTemplate({
    feature,
    name,
    kind,
    model,
    archivable: block !== null && hasArchiveFilter(block),
    permission: request.permission ?? null,
    event: event?.name ?? null,
  });
  return {
    changes: [
      fileChange(commandPath(request), null, template),
      fileChange(
        schemasPath,
        previousSchemas,
        addInputSchema(previousSchemas, {
          schemaName: commandSchemaName(name),
          withId: kind === "update" || kind === "delete",
        }),
      ),
    ],
    messages: errorMessages(request, model),
    nextSteps: [
      event === null
        ? customEventAdvice(feature)
        : `Add the fields a subscriber needs to ${event.name} in ${event.path}`,
    ],
  };
}

function commandSource(
  projectDir: string,
  request: CommandRequest,
  planned: {
    block: PrismaModelBlock | null;
    definition: ArchiveDefinitionPlan | null;
    event: EventPlan | null;
  },
): CommandSource | Promise<CommandSource> {
  const { block, definition, event } = planned;
  return isArchiveRequest(request) && definition !== null && event !== null
    ? archiveSource(request, definition, event.name)
    : rowSource(projectDir, request as RowCommandRequest, block, event);
}

async function localeChanges(
  facts: ProjectFacts,
  featureDir: string,
  messages: Record<string, string>,
): Promise<{
  changes: FileChanges[];
  skipped: SkippedEntry[];
  toTranslate: TranslateEntry[];
}> {
  const changes: FileChanges[] = [];
  const skipped: SkippedEntry[] = [];
  const toTranslate: TranslateEntry[] = [];
  const keys = Object.keys(messages).map((key) => `errors.${key}`);
  for (const locale of facts.state.locales) {
    const path = `${featureDir}/i18n/${locale}.json`;
    const previous = await readOptionalJson(facts.projectDir, path);
    const added = addMessages(previous, path, { errors: messages });
    changes.push(fileChange(path, previous, added.next));
    skipped.push(...added.skipped);
    if (locale !== SOURCE_LOCALE) {
      toTranslate.push({ path, keys });
    }
  }
  return { changes, skipped, toTranslate };
}

export const commandKind: ScaffoldKind = {
  name: "command",
  usage:
    "command <feature> <name> [--kind create|update|delete|archive|restore|custom] [--model <Name>] [--permission <key>] [--event <name>] [--reason required|optional]",
  positionals: ["feature", "name"],
  options: {
    kind: { type: "string", default: "create" },
    model: { type: "string" },
    permission: { type: "string" },
    event: { type: "string" },
    reason: { type: "string" },
  },
  async plan({ facts, positionals, values }) {
    const [feature, name] = positionals;
    const kind = String(values.kind);
    const reason = values.reason as string | undefined;
    const nameProblems = [
      await existingFeatureNameProblem(feature, facts),
      kebabNameProblem("Command", name),
      kindProblem(kind, COMMAND_KINDS),
      reasonOptionProblem(kind, reason),
    ].filter((problem) => problem !== null);
    if (nameProblems.length > 0) {
      return { refused: nameProblems };
    }
    const request = {
      feature,
      name,
      kind: kind as CommandKindName,
      model: values.model as string | undefined,
      permission: values.permission as string | undefined,
      event: values.event as string | undefined,
      reason,
    } as CommandRequest;
    const key = `${feature}.${name}`;
    const featureDir = `src/features/${feature}`;
    const modulePath = `${featureDir}/module.ts`;
    const moduleSource = await readOptional(facts.projectDir, modulePath);
    if (moduleSource === null) {
      return {
        refused: [commandsRefusal(modulePath, commandKeyProblem(key))],
      };
    }
    const resolved = await resolveModel(facts, request);
    const event =
      "problem" in resolved
        ? null
        : await planEvent(facts, request, resolved.block?.name ?? null);
    const definition =
      "block" in resolved &&
      resolved.block !== null &&
      isArchiveRequest(request)
        ? await planArchiveDefinition(facts.projectDir, {
            ...request,
            block: resolved.block,
          })
        : null;
    const moduleEdit = addCommandKey(moduleSource, key);
    const permission = permissionProblem({
      feature,
      permission: request.permission,
      moduleSource,
      modulePath,
      subject: "command",
    });
    if (
      "problem" in resolved ||
      "problem" in moduleEdit ||
      (event !== null && "problem" in event) ||
      (definition !== null && "problem" in definition) ||
      permission !== null
    ) {
      const moduleProblem = problemOf(moduleEdit);
      return {
        refused: [
          permission,
          problemOf(resolved),
          moduleProblem === null
            ? null
            : commandsRefusal(modulePath, moduleProblem),
          problemOf(definition),
          problemOf(event),
        ].filter((problem) => problem !== null),
      };
    }
    const source = await commandSource(facts.projectDir, request, {
      block: resolved.block,
      definition,
      event,
    });
    const catalogPath = `${featureDir}/extension-points.json`;
    const previousCatalog = await readOptionalJson(
      facts.projectDir,
      catalogPath,
    );
    const locales = await localeChanges(facts, featureDir, source.messages);
    const exportName = commandExportName(name);
    const { creates, edits } = mergeChanges([
      ...source.changes,
      ...(event === null ? [] : [event.change]),
      fileChange(modulePath, moduleSource, moduleEdit.next),
      fileChange(
        catalogPath,
        previousCatalog,
        addCatalogEntries(previousCatalog, {
          feature,
          ...(event === null
            ? {}
            : { events: { [event.name]: event.description } }),
          commands: { [key]: displayName(name) },
        }),
      ),
      ...locales.changes,
    ]);
    return {
      creates,
      edits,
      problems: [],
      skipped: locales.skipped,
      toTranslate: locales.toTranslate,
      nextSteps: [...source.nextSteps, "npm run verify"],
      tests: [
        isolationTestHint(feature, exportName),
        {
          kind: "unit",
          path: `${featureDir}/services/commands/__tests__/${name}-command.test.ts`,
          subjects: [exportName],
        },
      ],
      generate: true,
    };
  },
};
