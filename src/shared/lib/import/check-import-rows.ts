import { z } from "zod";
import type { ImportDefinition, ImportStep } from "./define-import";
import { ImportRefusedError } from "./import-refused-error";
import { problemField } from "./problem-field";

export type ImportRows = Readonly<Record<string, readonly unknown[]>>;

export interface ImportProblem {
  step: string;
  row: number;
  field: string;
}

export interface CheckedRow {
  step: ImportStep;
  row: number;
  sourceId: string | null;
  data: unknown;
}

export interface CheckedRows {
  rows: CheckedRow[];
  problems: ImportProblem[];
}

const rowWithId = z.object({
  id: z.union([z.string(), z.number(), z.bigint()]).transform(String),
});

function assertKnownSteps(
  { steps }: ImportDefinition,
  names: Iterable<string>,
): void {
  for (const name of names) {
    if (!steps.some((step) => step.name === name)) {
      throw new ImportRefusedError(
        "unknown-step",
        `There are rows for "${name}", but the import has no step with this name`,
      );
    }
  }
}

function sourceIdOf(source: unknown): string | null {
  return rowWithId.safeParse(source).data?.id ?? null;
}

function schemaProblems(
  { name, row: schema }: ImportStep,
  row: number,
  { issues }: z.ZodError,
): ImportProblem[] {
  return issues.map(({ path }) => ({
    step: name,
    row,
    field: problemField(schema, path),
  }));
}

export async function checkImportRows(
  definition: ImportDefinition,
  source: ImportRows,
): Promise<CheckedRows> {
  const rowsByStep = new Map(Object.entries(source));
  assertKnownSteps(definition, rowsByStep.keys());
  const rows: CheckedRow[] = [];
  const problems: ImportProblem[] = [];
  for (const step of definition.steps) {
    const usedIds = new Set<string>();
    for (const [index, value] of (rowsByStep.get(step.name) ?? []).entries()) {
      const row = index + 1;
      const sourceId = sourceIdOf(value);
      if (sourceId !== null) {
        if (usedIds.has(sourceId)) {
          problems.push({ step: step.name, row, field: "id" });
        }
        usedIds.add(sourceId);
      }
      const parsed = await step.row.safeParseAsync(value);
      if (parsed.success) {
        rows.push({ step, row, sourceId, data: parsed.data });
      } else {
        problems.push(...schemaProblems(step, row, parsed.error));
      }
    }
  }
  return { rows, problems };
}
