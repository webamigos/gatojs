import { compareDecimals } from "@/shared/lib/numbers";
import type { PriceStep } from "../contracts/price.types";

interface OrderedList {
  id: string;
  isForGroup: boolean;
  validFrom: Date | null;
  createdAt: Date;
}

const ALWAYS = Number.NEGATIVE_INFINITY;

function compareNumbers(left: number, right: number): number {
  return left === right ? 0 : Math.sign(left - right);
}

// WHY: a list of the group is more exact than a general one, and a list that began later
// replaces the older one. That is why the lowest price does not win.
export function compareLists(a: OrderedList, b: OrderedList): number {
  return (
    Number(b.isForGroup) - Number(a.isForGroup) ||
    compareNumbers(
      b.validFrom?.getTime() ?? ALWAYS,
      a.validFrom?.getTime() ?? ALWAYS,
    ) ||
    compareNumbers(b.createdAt.getTime(), a.createdAt.getTime()) ||
    (a.id < b.id ? 1 : -1)
  );
}

export function reachedStep<Step extends PriceStep>(
  steps: readonly Step[],
  quantity: string,
): Step | null {
  return steps
    .filter(({ minQuantity }) => compareDecimals(minQuantity, quantity) <= 0)
    .reduce<Step | null>(
      (best, step) =>
        best === null || compareDecimals(step.minQuantity, best.minQuantity) > 0
          ? step
          : best,
      null,
    );
}
