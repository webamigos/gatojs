import { compareDecimals } from "@/shared/lib/numbers";
import { quantitySchema, unitPriceSchema } from "../contracts/price.schemas";
import type { PriceStep } from "../contracts/price.types";

export interface PriceTextRow {
  key: number;
  minQuantity: string;
  unitPrice: string;
}

export interface RowProblem {
  minQuantity?: "invalid-quantity" | "repeated-step";
  unitPrice?: "invalid-price";
}

export function rowsOf(steps: readonly PriceStep[]): PriceTextRow[] {
  return steps.length === 0
    ? [{ key: 0, minQuantity: "0", unitPrice: "" }]
    : steps.map((step, key) => ({ key, ...step }));
}

export function stepsOf(rows: readonly PriceTextRow[]): PriceStep[] {
  const isLeftEmpty = rows.length === 1 && rows[0].unitPrice === "";
  return isLeftEmpty
    ? []
    : rows.map(({ minQuantity, unitPrice }) => ({ minQuantity, unitPrice }));
}

function isQuantity(text: string, digits: number): boolean {
  const { success, data = "" } = quantitySchema.safeParse(text);
  return success && (data.split(".")[1]?.length ?? 0) <= digits;
}

function quantityProblem(
  steps: readonly PriceStep[],
  index: number,
  digits: number,
): RowProblem["minQuantity"] {
  const { minQuantity } = steps[index];
  if (!isQuantity(minQuantity, digits)) {
    return "invalid-quantity";
  }
  return steps
    .slice(0, index)
    .some(
      (other) =>
        isQuantity(other.minQuantity, digits) &&
        compareDecimals(other.minQuantity, minQuantity) === 0,
    )
    ? "repeated-step"
    : undefined;
}

export function rowProblems(
  rows: readonly PriceTextRow[],
  digits: number,
): RowProblem[] {
  const steps = stepsOf(rows);
  return steps.map(({ unitPrice }, index) => ({
    minQuantity: quantityProblem(steps, index, digits),
    unitPrice: unitPriceSchema.safeParse(unitPrice).success
      ? undefined
      : "invalid-price",
  }));
}

export function problemsOfRows(
  problems: readonly RowProblem[],
  before: readonly PriceTextRow[],
  after: readonly PriceTextRow[],
): RowProblem[] {
  const byKey = new Map(before.map(({ key }, index) => [key, problems[index]]));
  return after.map(({ key }) => byKey.get(key) ?? {});
}

export function hasProblem(problems: readonly RowProblem[]): boolean {
  return problems.some(
    ({ minQuantity, unitPrice }) =>
      minQuantity !== undefined || unitPrice !== undefined,
  );
}

export function areStepsChanged(
  saved: readonly PriceStep[],
  rows: readonly PriceTextRow[],
): boolean {
  return (
    JSON.stringify(stepsOf(rowsOf(saved))) !== JSON.stringify(stepsOf(rows))
  );
}
