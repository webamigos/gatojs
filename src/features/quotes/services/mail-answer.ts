import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { activeUserWhere } from "@/shared/lib/auth/account-status-where";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { EventOf } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import { quoteAnsweredEmail } from "../emails/quote-answered";
import { quoteScope } from "./quote-scope";

async function salespersonEmail(
  organizationId: string,
  quoteId: string,
  actorUserId: string | null,
): Promise<string | null> {
  const quote = await prisma.quote.findFirst({
    where: {
      ...quoteScope.every("the salesperson of a quote hears about its answer"),
      id: quoteId,
      organizationId,
      archivedAt: anyArchiveState,
    },
    select: { ownerId: true },
  });
  // WHY: who wrote the answer down already knows it.
  if (!quote?.ownerId || quote.ownerId === actorUserId) {
    return null;
  }
  const member = await prisma.member.findFirst({
    where: {
      organizationId,
      userId: quote.ownerId,
      user: activeUserWhere(new Date()),
    },
    select: { user: { select: { email: true } } },
  });
  return member?.user.email ?? null;
}

export async function mailAnswer({
  id,
  name,
  organizationId,
  actorUserId,
  payload: { quoteId, number },
}: EventOf<"quotes.accepted"> | EventOf<"quotes.rejected">): Promise<void> {
  const to = await salespersonEmail(organizationId, quoteId, actorUserId);
  if (to === null) {
    return;
  }
  const result = await sendEmail({
    template: quoteAnsweredEmail,
    to,
    props: {
      number,
      answer: name === "quotes.accepted" ? "accepted" : "rejected",
      url: `${env.APP_URL.replace(/\/$/, "")}/quotes/${quoteId}`,
    },
    locale: defaultLocale,
    organizationId,
    idempotencyKey: `quotes.answer:${id}`,
  });
  if (!result.ok) {
    logger.error("[QUOTES] The mail about an answer was not sent", {
      organizationId,
      quoteId,
      code: result.code,
    });
  }
}
