import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { refusal } from "./refusal";

// WHY: only the root client has $disconnect; it would release the row lock after each statement.
export type NumberingTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0] & { $disconnect?: never };

export type NumberingContext = Pick<OrgContext, "organizationId" | "timezone">;

export interface CounterKey {
  organizationId: string;
  key: string;
  period: string;
}

export function todayOf({ timezone }: NumberingContext): string {
  return calendarDayInTimeZone(new Date(), timezone);
}

export async function raiseCounter(
  tx: NumberingTransaction,
  counter: CounterKey,
  value: number,
  maxSkip = Number.POSITIVE_INFINITY,
): Promise<{ previous: number }> {
  await tx.numberSequence.createMany({
    data: [{ ...counter, lastValue: 0 }],
    skipDuplicates: true,
  });
  // WHY: adding 0 locks the row and reads it in one statement, so no other transaction
  // can move the counter between this read and the raise below.
  const { lastValue: previous } = await tx.numberSequence.update({
    where: { organizationId_key_period: counter },
    data: { lastValue: { increment: 0 } },
    select: { lastValue: true },
  });
  if (value - previous > maxSkip) {
    throw refusal("numbering.number-too-far-ahead");
  }
  await tx.numberSequence.updateMany({
    where: { ...counter, lastValue: { lt: value } },
    data: { lastValue: value },
  });
  return { previous };
}
