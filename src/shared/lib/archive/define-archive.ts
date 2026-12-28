import { Prisma } from "@/generated/prisma/client";
import type { ArchiveReasonRule } from "./archive-reason";

type CandidateModel = Exclude<Prisma.ModelName, "Member" | "Invitation">;

type RecordOf<Model extends Prisma.ModelName> =
  Prisma.TypeMap["model"][Model]["payload"]["scalars"];

// WHY: checked in both directions, because a required column also fits a nullable type.
type HasColumns<Model extends Prisma.ModelName, Columns> =
  RecordOf<Model> extends Columns
    ? Columns extends Pick<
        RecordOf<Model>,
        keyof Columns & keyof RecordOf<Model>
      >
      ? true
      : false
    : false;

interface ArchiveColumns {
  id: string;
  organizationId: string;
  archivedAt: Date | null;
  archivedById: string | null;
}

export type ArchivableModel = {
  [Model in CandidateModel]: HasColumns<Model, ArchiveColumns> extends true
    ? Model
    : never;
}[CandidateModel];

type ReasonRuleOf<Model extends ArchivableModel> =
  HasColumns<Model, { archiveReason: string | null }> extends true
    ? ArchiveReasonRule
    : never;

export interface ArchiveOptions<Model extends ArchivableModel> {
  key: string;
  model: Model;
  reason?: ReasonRuleOf<Model>;
}

export interface ArchiveDefinition<
  Model extends ArchivableModel = ArchivableModel,
> {
  readonly key: string;
  readonly model: Model;
  readonly reason?: ArchiveReasonRule;
}

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;

function hasReasonColumn(model: string): boolean {
  const columns = new Map<string, object>(Object.entries(Prisma)).get(
    `${model}ScalarFieldEnum`,
  );
  return columns !== undefined && "archiveReason" in columns;
}

export function defineArchive<const Model extends ArchivableModel>({
  key,
  model,
  reason,
}: ArchiveOptions<Model>): ArchiveDefinition<Model> {
  if (!KEY_PATTERN.test(key)) {
    throw new Error(`archive ${key}: the key must look like <module>.<name>`);
  }
  if (reason !== undefined && !hasReasonColumn(model)) {
    throw new Error(
      `archive ${key}: reason needs a nullable text column archiveReason on ${model}`,
    );
  }
  return Object.freeze({ key, model, reason });
}
