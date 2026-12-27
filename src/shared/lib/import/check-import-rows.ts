import { z } from "zod";
import type { ImportDefinition, ImportStep } from "./define-import";
import { ImportRefusedError } from "./import-refused-error";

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

async function checkRow(
  step: ImportStep,
  row: number,
  source: unknown,
): Promise<CheckedRows> {
  const parsed = await step.row.safeParseAsync(source);
  if (parsed.success) {
    return {
      rows: [{ step, row, sourceId: sourceIdOf(source), data: parsed.data }],
      problems: [],
    };
  }
  const problems = parsed.error.issues.map((issue) => ({
    step: step.name,
    row,
    field: issue.path.join("."),
  }));
  return { rows: [], problems };
}

export async function checkImportRows(
  definition: ImportDefinition,
  source: ImportRows,
): Promise<CheckedRows> {
  const rowsByStep = new Map(Object.entries(source));
  assertKnownSteps(definition, rowsByStep.keys());
  const checked: CheckedRows = { rows: [], problems: [] };
  for (const step of definition.steps) {
    for (const [index, row] of (rowsByStep.get(step.name) ?? []).entries()) {
      const { rows, problems } = await checkRow(step, index + 1, row);
      checked.rows.push(...rows);
      checked.problems.push(...problems);
    }
  }
  return checked;
}
