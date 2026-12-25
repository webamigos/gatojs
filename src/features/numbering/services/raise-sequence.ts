import type { Numbering } from "../define-numbering";
import {
  raiseCounter,
  type NumberingContext,
  type NumberingTransaction,
} from "./counter";
import { renderNumber } from "./number-format";
import { periodOf } from "./period";

export async function raiseSequence(
  tx: NumberingTransaction,
  { organizationId }: NumberingContext,
  numbering: Numbering,
  { day, value }: { day: string; value: number },
): Promise<void> {
  // WHY: rendering throws a RangeError for a value or a day that no number can have.
  renderNumber(numbering, { value, day });
  await raiseCounter(
    tx,
    { organizationId, key: numbering.key, period: periodOf(numbering, day) },
    value,
  );
}
