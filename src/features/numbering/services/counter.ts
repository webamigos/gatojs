import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";

export type NumberingTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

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
): Promise<{ previous: number }> {
  const where = { organizationId_key_period: counter };
  await tx.numberSequence.createMany({
    data: [{ ...counter, lastValue: 0 }],
    skipDuplicates: true,
  });
  // WHY: adding 0 locks the row and reads it in one statement, so no other transaction
  // can move the counter between this read and the raise below.
  const { lastValue: previous } = await tx.numberSequence.update({
    where,
    data: { lastValue: { increment: 0 } },
    select: { lastValue: true },
  });
  if (previous < value) {
    await tx.numberSequence.update({
      where,
      data: { lastValue: value },
      select: { lastValue: true },
    });
  }
  return { previous };
}
