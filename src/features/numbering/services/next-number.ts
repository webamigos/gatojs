import type { Numbering } from "../define-numbering";
import {
  todayOf,
  type NumberingContext,
  type NumberingTransaction,
} from "./counter";
import { periodOf } from "./period";
import { renderNextNumber } from "./render-next-number";

export async function nextNumber(
  tx: NumberingTransaction,
  context: NumberingContext,
  numbering: Numbering,
  { day = todayOf(context) }: { day?: string } = {},
): Promise<{ number: string; value: number; period: string }> {
  const period = periodOf(numbering, day);
  const counter = {
    organizationId: context.organizationId,
    key: numbering.key,
    period,
  };
  const { lastValue: value } = await tx.numberSequence.upsert({
    where: { organizationId_key_period: counter },
    create: { ...counter, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
    select: { lastValue: true },
  });
  return { number: renderNextNumber(numbering, { value, day }), value, period };
}
