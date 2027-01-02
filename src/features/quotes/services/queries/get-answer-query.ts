import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { answerKindSchema } from "../../contracts/answer.schemas";
import type { AnswerDetails } from "../../contracts/answer.types";
import { shownVersionId } from "../shown-version";

export async function getAnswerQuery(
  quoteId: string,
  versionNumber?: number,
): Promise<AnswerDetails | null> {
  const context = await requirePermission("quotes.view");
  const { organizationId, timezone } = context;
  const versionId = await shownVersionId(context, quoteId, versionNumber);
  const saved =
    versionId === null
      ? null
      : await prisma.quoteAnswer.findFirst({
          where: { versionId, organizationId },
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
        });
  if (saved === null) {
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
