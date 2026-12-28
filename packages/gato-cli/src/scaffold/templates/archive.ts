import { camelCase } from "../names.js";
import { withoutText } from "../source-text.js";
import {
  commandExportName,
  commandFunction,
  commandProperties,
} from "./command.js";
import type { NamedImport } from "./contracts.js";
import { firstFitting, fitsPrintWidth, indented } from "./print-width.js";
import { modelCamel, modelKebab } from "./prisma-model.js";

export const ARCHIVE_REASONS = ["required", "optional"] as const;

export type ArchiveReason = (typeof ARCHIVE_REASONS)[number];

export type ArchiveKindName = "archive" | "restore";

export const ARCHIVE_EVENT_IMPORT: NamedImport = {
  name: "archiveEvent",
  from: "@/shared/lib/archive/archive.schemas",
};

const ARCHIVE_RUNNERS = {
  archive: "runArchive",
  restore: "runRestore",
} as const;
const ARCHIVED_VIEW_ADVICE =
  "Lists leave out archived records: query them with archivedAt: archivedOnly from @/shared/lib/archive/archive-state and switch the view with ArchivedFilter from @/shared/components/archive/archived-filter";
const REASON_PROPERTY = /\breason:\s*("+)/;

export function archiveDefinitionName(model: string): string {
  return `${modelCamel(model)}Archive`;
}

export function archiveDefinitionFile(model: string): string {
  return `${modelKebab(model)}-archive`;
}

export function archiveDefinitionTemplate(input: {
  feature: string;
  model: string;
  reason: ArchiveReason | null;
}): string {
  const { feature, model, reason } = input;
  const head = `export const ${archiveDefinitionName(model)} =`;
  const properties = [
    `key: "${feature}.${modelKebab(model)}",`,
    `model: "${model}",`,
    ...(reason === null ? [] : [`reason: "${reason}",`]),
  ];
  const nested = indented(properties, "    ");
  const call = `${head} defineArchive(`;
  const broken = fitsPrintWidth(call)
    ? `${call}\n  {\n${nested}\n  },\n);`
    : `${head}\n  defineArchive({\n${nested}\n  });`;
  const statement = fitsPrintWidth(`${call}{`)
    ? `${call}{\n${indented(properties, "  ")}\n});`
    : broken;
  return `import { defineArchive } from "@/shared/lib/archive/define-archive";

${statement}
`;
}

export function definedArchiveReason(definition: string): ArchiveReason | null {
  const match = REASON_PROPERTY.exec(withoutText(definition));
  if (match === null) {
    return null;
  }
  const end = match.index + match[0].length;
  const text = definition.slice(end - match[1].length + 1, end - 1);
  return ARCHIVE_REASONS.find((reason) => reason === text) ?? null;
}

function emitArguments(event: string): string[] {
  return [JSON.stringify(event), "{ recordId }", "{ tx }"];
}

function emitCall(event: string, indent: string): string {
  const [name, payload, options] = emitArguments(event);
  return firstFitting(
    [`${indent}emit(${name}, ${payload}, ${options}),`],
    `${indent}emit(\n${indent}  ${name},\n${indent}  ${payload},\n${indent}  ${options},\n${indent}),`,
  );
}

function archiveRun(
  kind: ArchiveKindName,
  definition: string,
  event: string,
): string {
  const runner = ARCHIVE_RUNNERS[kind];
  const callback = "(tx, { recordId }) =>";
  const huggedHead = `    ${runner}(${definition}, context, input, ${callback}`;
  const brokenHead = `    ${runner}(
      ${definition},
      context,
      input,
      ${callback}`;
  const inlineEmit = `emit(${emitArguments(event).join(", ")}),`;
  const call = fitsPrintWidth(huggedHead)
    ? `${huggedHead}\n${emitCall(event, "      ")}`
    : firstFitting(
        [`${brokenHead} ${inlineEmit}`],
        `${brokenHead}\n${emitCall(event, "        ")}`,
      );
  return `  run: (input, context, emit) =>\n${call}\n    ),`;
}

export function archiveCommandTemplate(input: {
  feature: string;
  name: string;
  kind: ArchiveKindName;
  model: string;
  permission: string | null;
  event: string;
}): string {
  const { feature, name, kind, model, permission, event } = input;
  const definition = archiveDefinitionName(model);
  const resultType = "OperationResult<ArchivedRecord>";
  return `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { ${ARCHIVE_RUNNERS[kind]} } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { ${definition} } from "../../${archiveDefinitionFile(model)}";

const ${camelCase(name)} = defineCommand({
${commandProperties({
  feature,
  name,
  permission,
  event,
  schema: "archiveInputSchema",
  deniedCode: "core.denied",
  invalidInputCode: "core.invalid-input",
})}
${archiveRun(kind, definition, event)}
});

${commandFunction(name, resultType)}
`;
}

export function archiveButtonStep(
  kind: ArchiveKindName,
  name: string,
  reason: ArchiveReason | null,
): string {
  const action = `action={${commandExportName(name)}}`;
  if (kind === "restore") {
    return `Show RestoreButton from @/shared/components/archive/restore-button with ${action}. ${ARCHIVED_VIEW_ADVICE}`;
  }
  const step = `Show ArchiveButton from @/shared/components/archive/archive-button with ${action}`;
  return reason === null ? step : `${step} and reason="${reason}"`;
}
