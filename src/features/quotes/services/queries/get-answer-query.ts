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
  throw new Error("not implemented");
}
