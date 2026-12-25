import { prisma } from "@/shared/lib/prisma";
import type { Numbering } from "../define-numbering";
import { todayOf, type NumberingContext } from "./counter";
import { periodOf } from "./period";
import { renderNextNumber } from "./render-next-number";

export async function previewNextNumber(
  context: NumberingContext,
  numbering: Numbering,
  { day = todayOf(context) }: { day?: string } = {},
): Promise<{ number: string; value: number }> {
  const counter = await prisma.numberSequence.findUnique({
    where: {
      organizationId_key_period: {
        organizationId: context.organizationId,
        key: numbering.key,
        period: periodOf(numbering, day),
      },
    },
    select: { lastValue: true },
  });
  const value = (counter?.lastValue ?? 0) + 1;
  return { number: renderNextNumber(numbering, { value, day }), value };
}
