import type { z } from "zod";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { prisma } from "@/shared/lib/prisma";

export type ImportTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export type ImportRowResult = "created" | "skipped";

export interface ImportStepContext {
  readonly organizationId: string;
  readonly job: OrganizationJobContext;
  id(type: string, sourceId: string): string;
  userId(sourceId: string): string | null;
}

export interface ImportStep<S extends z.ZodType = z.ZodType> {
  name: string;
  row: S;
  write(
    tx: ImportTransaction,
    row: z.output<S>,
    ctx: ImportStepContext,
  ): Promise<ImportRowResult>;
}

export interface ImportDefinition {
  key: string;
  steps: readonly ImportStep[];
}

export function defineImportStep<S extends z.ZodType>(
  step: ImportStep<S>,
): ImportStep<S> {
  return step;
}

export function defineImport(definition: ImportDefinition): ImportDefinition {
  return definition;
}
