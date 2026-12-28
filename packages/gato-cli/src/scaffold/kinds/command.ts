import { GATO_COMMAND } from "../../cli.js";
import { MAX_DESCRIPTION_LENGTH } from "../../generate/extension-points.js";
import { topLevelNames } from "../identifiers.js";
import { addCommandKey, commandKeyProblem } from "../module-file.js";
import {
  commandEventName,
  displayName,
  eventNameProblem,
  existingFeatureNameProblem,
  kebabNameProblem,
  modelEventName,
} from "../names.js";
import {
  hasArchiveFilter,
  missingArchiveColumns,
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
import { addInputSchema, ID_SCHEMA_IMPORT } from "../templates/contracts.js";
import { addEventSchema, type EventSchema } from "../templates/events.js";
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
  planArchiveDefinition,
  reasonOptionProblem,
} from "./archive-definition.js";
import { commandNameProblem } from "./command-name.js";
import {
  bindModel,
  type FileChanges,
  fileChange,
  isolationTestHint,
  kindProblem,
  mergeChanges,
  type ModelBinding,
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

type CommandPlan = { source: CommandSource; event: EventPlan | null };

type RefusedCommand = { problems: string[] };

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

function bindCommandModel(
  facts: ProjectFacts,
  { feature, model }: CommandRequest,
): Promise<ModelBinding | { problem: string }> {
  return bindModel(facts.projectDir, {
    feature,
    requested: model,
    noModelProblem: `Feature ${feature} has no model; run: ${GATO_COMMAND} new model ${feature} <Name>, or use --kind custom`,
  });
}

async function resolveRowModel(
  facts: ProjectFacts,
  request: RowCommandRequest,
): Promise<{ block: PrismaModelBlock | null } | { problem: string }> {
  if (request.kind === "custom") {
    return { block: null };
  }
  const binding = await bindCommandModel(facts, request);
  if ("problem" in binding || request.kind === "delete") {
    return binding;
  }
  const { block, knownModels } = binding;
  const required = requiredColumns(block, knownModels);
  return required.length === 0
    ? { block }
    : {
        problem: `Model ${block.name} has required columns: ${required.join(", ")}. Use --kind custom, or write the command by hand`,
      };
}

async function resolveArchivableModel(
  facts: ProjectFacts,
  request: ArchiveCommandRequest,
): Promise<{ block: PrismaModelBlock } | { problem: string }> {
  const binding = await bindCommandModel(facts, request);
  if ("problem" in binding) {
    return binding;
  }
  const missing = missingArchiveColumns(binding.block);
  return missing.length === 0
    ? binding
    : {
        problem: `Model ${binding.block.name} is not archivable; it needs ${missing.join(" and ")}`,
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
  input: {
    feature: string;
    name: string;
    model: string | null;
    schema: EventSchema;
  },
): Promise<EventPlan | { problem: string }> {
  const { feature, name, model } = input;
  const nameProblem = eventNameProblem(feature, name);
  if (nameProblem !== null) {
    return { problem: nameProblem };
  }
  const path = `src/features/${feature}/events.ts`;
  const previous = await readOptional(facts.projectDir, path);
  const schema = addEventSchema(previous, { path, name, ...input.schema });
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

function problemsOf(...results: readonly object[]): string[] {
  return results.flatMap((result) =>
    "problem" in result ? [String(result.problem)] : [],
  );
}

function customEventAdvice(feature: string): string {
  return `If the command writes data, declare an event in src/features/${feature}/events.ts, list it in the command's events and call emit after the write. Without an event npm run verify fails.`;
}

function commandPath({ feature, name }: CommandRequest): string {
  return `src/features/${feature}/services/commands/${name}-command.ts`;
}

async function planArchiveCommand(
  facts: ProjectFacts,
  request: ArchiveCommandRequest,
): Promise<CommandPlan | RefusedCommand> {
  const { feature, name, kind } = request;
  const resolved = await resolveArchivableModel(facts, request);
  if ("problem" in resolved) {
    return { problems: [resolved.problem] };
  }
  const { block } = resolved;
  const model = block.name;
  const definition = await planArchiveDefinition(facts.projectDir, {
    feature,
    block,
    reason: request.reason,
  });
  const event = await planEvent(facts, {
    feature,
    name: request.event ?? modelEventName(feature, kind, model),
    model,
    schema: { shared: ARCHIVE_EVENT_IMPORT },
  });
  if ("problem" in definition || "problem" in event) {
    return { problems: problemsOf(definition, event) };
  }
  const template = archiveCommandTemplate({
    feature,
    name,
    kind,
    model,
    permission: request.permission ?? null,
    event: event.name,
  });
  const nameProblem = commandNameProblem(request, {
    model,
    names: topLevelNames(template),
  });
  if (nameProblem !== null) {
    return { problems: [nameProblem] };
  }
  return {
    event,
    source: {
      changes: [
        fileChange(commandPath(request), null, template),
        definition.change,
      ],
      messages: failedMessage(name),
      nextSteps: [archiveButtonStep(kind, name, definition.reason)],
    },
  };
}

async function planRowCommand(
  facts: ProjectFacts,
  request: RowCommandRequest,
): Promise<CommandPlan | RefusedCommand> {
  const { feature, name, kind } = request;
  const resolved = await resolveRowModel(facts, request);
  if ("problem" in resolved) {
    return { problems: [resolved.problem] };
  }
  const { block } = resolved;
  const model = block?.name ?? null;
  const eventName = commandEventName({
    feature,
    kind,
    model,
    event: request.event,
  });
  const event =
    eventName === null
      ? null
      : await planEvent(facts, {
          feature,
          name: eventName,
          model,
          schema: {
            fields:
              model === null ? {} : { [eventIdField(model)]: "z.string()" },
          },
        });
  if (event !== null && "problem" in event) {
    return { problems: [event.problem] };
  }
  const template = commandTemplate({
    feature,
    name,
    kind,
    model,
    archivable: block !== null && hasArchiveFilter(block),
    permission: request.permission ?? null,
    event: event?.name ?? null,
  });
  const nameProblem = commandNameProblem(request, {
    model,
    names: [...topLevelNames(template), ID_SCHEMA_IMPORT.name],
  });
  if (nameProblem !== null) {
    return { problems: [nameProblem] };
  }
  const schemasPath = `src/features/${feature}/contracts/${feature}.schemas.ts`;
  const previousSchemas = await readOptional(facts.projectDir, schemasPath);
  return {
    event,
    source: {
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
    },
  };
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
    const planned = isArchiveRequest(request)
      ? await planArchiveCommand(facts, request)
      : await planRowCommand(facts, request);
    const moduleEdit = addCommandKey(moduleSource, key);
    const permission = permissionProblem({
      feature,
      permission: request.permission,
      moduleSource,
      modulePath,
      subject: "command",
    });
    if (
      "problems" in planned ||
      "problem" in moduleEdit ||
      permission !== null
    ) {
      return {
        refused: [
          ...(permission === null ? [] : [permission]),
          ...("problem" in moduleEdit
            ? [commandsRefusal(modulePath, moduleEdit.problem)]
            : []),
          ...("problems" in planned ? planned.problems : []),
        ],
      };
    }
    const { source, event } = planned;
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
