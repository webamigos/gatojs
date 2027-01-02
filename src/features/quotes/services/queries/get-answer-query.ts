import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { answerKindSchema } from "../../contracts/answer.schemas";
import type { AnswerDetails } from "../../contracts/answer.types";
import { quoteScope } from "../quote-scope";

export async function getAnswerQuery(
  quoteId: string,
): Promise<AnswerDetails | null> {
  const context = await requirePermission("quotes.view");
  if (!isId(quoteId)) {
    return null;
  }
  const { organizationId, timezone } = context;
  const quote = await prisma.quote.findFirst({
    where: quoteScope.where(context, {
      id: quoteId,
      organizationId,
      archivedAt: anyArchiveState,
    }),
    select: {
      currentVersion: {
        select: {
          answer: {
            select: {
              answer: true,
              firstName: true,
              lastName: true,
              email: true,
              comment: true,
              consentText: true,
              answeredAt: true,
              recordedBy: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  const saved = quote?.currentVersion?.answer;
  if (!saved) {
    return null;
  }
  const { firstName, lastName, email, comment } = saved;
  return {
    answer: answerKindSchema.parse(saved.answer),
    answeredOn: calendarDayInTimeZone(saved.answeredAt, timezone),
    name: [firstName, lastName].filter(Boolean).join(" ") || null,
    email,
    comment,
    consentText: saved.consentText,
    recordedBy: saved.recordedBy?.name ?? null,
  };
}
