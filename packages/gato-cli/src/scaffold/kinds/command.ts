import { commandPrefix, type CliDistribution } from "../../cli.js";
import { MAX_DESCRIPTION_LENGTH } from "../../generate/extension-points.js";
import {
  addCommandKey,
  commandKeyProblem,
  declaredPermissions,
} from "../module-file.js";
import {
  commandEventName,
  displayName,
  eventNameProblem,
  existingFeatureNameProblem,
  kebabNameProblem,
} from "../names.js";
import { requiredColumns } from "../prisma-models.js";
import {
  type CommandKindName,
  commandExportName,
  commandSchemaName,
  commandTemplate,
  eventIdField,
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
  bindModel,
  type FileChanges,
  fileChange,
  isolationTestHint,
  kindProblem,
  mergeChanges,
  readOptional,
  readOptionalJson,
} from "./data-access.js";

const COMMAND_KINDS = ["create", "update", "delete", "custom"] as const;
const SOURCE_LOCALE = "en";
const SHORTENED_ENDING = "...";

type CommandRequest = {
  feature: string;
  name: string;
  kind: CommandKindName;
  model: string | undefined;
  permission: string | undefined;
  event: string | undefined;
};

type EventPlan = {
  name: string;
  description: string;
  path: string;
  change: FileChanges;
};

function errorMessages(
  request: CommandRequest,
  model: string | null,
): Record<string, string> {
  const messages: Record<string, string> = {
    [`${request.name}-failed`]: `Could not ${request.name.replaceAll("-", " ")}`,
    [`${request.name}-denied`]: "You do not have access to this action",
    [`${request.name}-invalid`]: "Check the entered data",
  };
  if (model !== null && request.kind !== "create") {
    messages[`${request.name}-not-found`] =
      `${displayName(modelKebab(model))} not found`;
  }
  return messages;
}

function permissionProblem(
  request: CommandRequest,
  moduleSource: string,
  modulePath: string,
): string | null {
  const { permission, feature } = request;
  if (permission === undefined) {
    return null;
  }
  if (!permission.startsWith(`${feature}.`)) {
    return `Permission "${permission}" must start with "${feature}."`;
  }
  const declared = declaredPermissions(moduleSource);
  if (declared === null) {
    return `Cannot read permissions in ${modulePath}; write the command's permission by hand`;
  }
  return declared.includes(permission)
    ? null
    : `Permission ${permission} is not declared in ${modulePath}`;
}

async function resolveModel(
  facts: ProjectFacts,
  request: CommandRequest,
  distribution: CliDistribution,
): Promise<{ model: string | null } | { problem: string }> {
  if (request.kind === "custom") {
    return { model: null };
  }
  const binding = await bindModel(facts.projectDir, {
    feature: request.feature,
    requested: request.model,
    noModelProblem: `Feature ${request.feature} has no model; run: ${commandPrefix(distribution)} new model ${request.feature} <Name>, or use --kind custom`,
  });
  if ("problem" in binding) {
    return binding;
  }
  const { name } = binding.block;
  const required =
    request.kind === "delete"
      ? []
      : requiredColumns(binding.block, binding.knownModels);
  return required.length === 0
    ? { model: name }
    : {
        problem: `Model ${name} has required columns: ${required.join(", ")}. Use --kind custom, or write the command by hand`,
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
    fields: model === null ? {} : { [eventIdField(model)]: "z.string()" },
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
    "command <feature> <name> [--kind create|update|delete|custom] [--model <Name>] [--permission <key>] [--event <name>]",
  positionals: ["feature", "name"],
  options: {
    kind: { type: "string", default: "create" },
    model: { type: "string" },
    permission: { type: "string" },
    event: { type: "string" },
  },
  async plan({ facts, positionals, values, distribution }) {
    const [feature, name] = positionals;
    const kind = String(values.kind);
    const nameProblems = [
      await existingFeatureNameProblem(feature, facts, distribution),
      kebabNameProblem("Command", name),
      kindProblem(kind, COMMAND_KINDS),
    ].filter((problem) => problem !== null);
    if (nameProblems.length > 0) {
      return { refused: nameProblems };
    }
    const request: CommandRequest = {
      feature,
      name,
      kind: kind as CommandKindName,
      model: values.model as string | undefined,
      permission: values.permission as string | undefined,
      event: values.event as string | undefined,
    };
    const key = `${feature}.${name}`;
    const featureDir = `src/features/${feature}`;
    const modulePath = `${featureDir}/module.ts`;
    const moduleSource = await readOptional(facts.projectDir, modulePath);
    if (moduleSource === null) {
      return {
        refused: [commandsRefusal(modulePath, commandKeyProblem(key))],
      };
    }
    const resolved = await resolveModel(facts, request, distribution);
    const event =
      "problem" in resolved
        ? null
        : await planEvent(facts, request, resolved.model);
    const moduleEdit = addCommandKey(moduleSource, key);
    const permission = permissionProblem(request, moduleSource, modulePath);
    if (
      "problem" in resolved ||
      "problem" in moduleEdit ||
      (event !== null && "problem" in event) ||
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
          problemOf(event),
        ].filter((problem) => problem !== null),
      };
    }
    const { model } = resolved;
    const schemasPath = `${featureDir}/contracts/${feature}.schemas.ts`;
    const catalogPath = `${featureDir}/extension-points.json`;
    const previousSchemas = await readOptional(facts.projectDir, schemasPath);
    const previousCatalog = await readOptionalJson(
      facts.projectDir,
      catalogPath,
    );
    const locales = await localeChanges(
      facts,
      featureDir,
      errorMessages(request, model),
    );
    const exportName = commandExportName(name);
    const { creates, edits } = mergeChanges([
      fileChange(
        `${featureDir}/services/commands/${name}-command.ts`,
        null,
        commandTemplate({
          feature,
          name,
          kind: request.kind,
          model,
          permission: request.permission ?? null,
          event: event?.name ?? null,
        }),
      ),
      fileChange(
        schemasPath,
        previousSchemas,
        addInputSchema(previousSchemas, {
          schemaName: commandSchemaName(name),
          withId: request.kind === "update" || request.kind === "delete",
        }),
      ),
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
      nextSteps: [
        ...(event === null
          ? []
          : [
              `Add the fields a subscriber needs to ${event.name} in ${event.path}`,
            ]),
        "npm run verify",
      ],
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
