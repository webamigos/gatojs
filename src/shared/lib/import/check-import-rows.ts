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

function idOf(row: unknown): string | null {
  return rowWithId.safeParse(row).data?.id ?? null;
}

async function checkValue(
  schema: z.ZodType,
  value: unknown,
): Promise<{ data?: unknown; badFields: string[] }> {
  try {
    const { data, error } = await schema.safeParseAsync(value);
    const issues = error?.issues ?? [];
    return {
      data,
      badFields: issues.map(({ path }) => problemField(schema, path, value)),
    };
  } catch {
    // WHY: the message of an error thrown by a schema can quote the row, so only the row is named.
    return { badFields: [""] };
  }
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
      const sourceId = idOf(value);
      const { data, badFields } = await checkValue(step.row, value);
      const id = idOf(data) ?? sourceId;
      if (id !== null) {
        if (usedIds.has(id)) {
          badFields.push("id");
        }
        usedIds.add(id);
      }
      problems.push(
        ...badFields.map((field) => ({ step: step.name, row, field })),
      );
      if (badFields.length === 0) {
        rows.push({ step, row, sourceId, data });
      }
    }
  }
  return { rows, problems };
}
