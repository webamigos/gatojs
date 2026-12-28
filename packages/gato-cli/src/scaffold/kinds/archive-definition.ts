import { camelCase } from "../names.js";
import { hasArchiveReason, type PrismaModelBlock } from "../prisma-models.js";
import {
  ARCHIVE_REASONS,
  archiveDefinitionFile,
  archiveDefinitionName,
  archiveDefinitionTemplate,
  type ArchiveKindName,
  type ArchiveReason,
  definedArchiveReason,
} from "../templates/archive.js";
import { modelKebab } from "../templates/prisma-model.js";
import { type FileChanges, fileChange, readOptional } from "./data-access.js";

export type ArchiveDefinitionPlan = {
  model: string;
  reason: ArchiveReason | null;
  change: FileChanges;
};

export function reasonOptionProblem(
  kind: string,
  reason: string | undefined,
): string | null {
  if (reason === undefined) {
    return null;
  }
  if (kind !== "archive") {
    return "--reason is only for --kind archive";
  }
  return ARCHIVE_REASONS.some((known) => known === reason)
    ? null
    : `--reason "${reason}": use one of ${ARCHIVE_REASONS.join(", ")}`;
}

export async function planArchiveDefinition(
  projectDir: string,
  input: {
    feature: string;
    name: string;
    kind: ArchiveKindName;
    block: PrismaModelBlock;
    reason: ArchiveReason | undefined;
  },
): Promise<ArchiveDefinitionPlan | { problem: string }> {
  const { feature, name, kind, block, reason } = input;
  const model = block.name;
  const path = `src/features/${feature}/${archiveDefinitionFile(model)}.ts`;
  const definition = archiveDefinitionName(model);
  if (camelCase(name) === definition) {
    return {
      problem: `Command name "${name}" clashes with ${definition} in ${path}; choose another name such as ${kind}-${modelKebab(model)}`,
    };
  }
  const reasonColumn = hasArchiveReason(block);
  if (reason !== undefined && !reasonColumn) {
    return {
      problem: `Model ${model} has no column archiveReason; add archiveReason String? @map("archive_reason") to it`,
    };
  }
  const previous = await readOptional(projectDir, path);
  if (previous !== null) {
    return reason === undefined
      ? {
          model,
          reason: definedArchiveReason(previous),
          change: fileChange(path, previous, previous),
        }
      : { problem: `${path} already exists; set reason there` };
  }
  const written = reason ?? (reasonColumn ? "optional" : null);
  return {
    model,
    reason: written,
    change: fileChange(
      path,
      null,
      archiveDefinitionTemplate({ feature, model, reason: written }),
    ),
  };
}
