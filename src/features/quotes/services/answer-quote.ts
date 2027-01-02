import { holdShareLink } from "@/features/share-links/api";
import type { OpenShareLink } from "@/features/share-links/server";
import { auditTransition, externalActor } from "@/features/workflows/api";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { appTimezone } from "@/shared/lib/auth/org-context";
import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, resolveTimezone } from "@/shared/lib/timezone";
import type { AnswerQuoteValues } from "../contracts/answer.schemas";
import type { SavedAnswer } from "../contracts/answer.types";
import { buyerSchema, type Buyer } from "../contracts/buyer.schemas";
import { QUOTE_TARGET } from "../contracts/shared-quote";
import { quoteWorkflow } from "../quote-workflow";
import { consentText } from "./consent-text";
import { lockQuote, refusal, type QuoteClient } from "./quote-client";
import { quoteScope } from "./quote-scope";
import { answerPayloads, answerRefusal, saveAnswer } from "./save-answer";

const SENT_TO_CUSTOMER = "the link of a version answers this version";

async function lockedVersion(
  tx: QuoteClient,
  { organizationId, targetId }: OpenShareLink,
) {
  const where = {
    id: targetId,
    organizationId,
    quote: {
      ...quoteScope.every(SENT_TO_CUSTOMER),
      organizationId,
      archivedAt: anyArchiveState,
    },
  };
  const found = await tx.quoteVersion.findFirst({
    where,
    select: { quoteId: true },
  });
  if (found === null) {
    throw refusal("quotes.link-closed");
  }
  await lockQuote(tx, { organizationId }, found.quoteId);
  const { organization, answer, buyer, net, gross, ...version } =
    await tx.quoteVersion.findFirstOrThrow({
      where,
      select: {
        id: true,
        versionNumber: true,
        status: true,
        validUntil: true,
        net: true,
        gross: true,
        buyer: true,
        organization: { select: { timezone: true } },
        answer: { select: { answeredAt: true } },
        quote: {
          select: {
            ...quoteScope.every(SENT_TO_CUSTOMER),
            id: true,
            number: true,
            currency: true,
          },
        },
      },
    });
  return {
    version: { ...version, net: net.toFixed(), gross: gross.toFixed() },
    buyer: buyerSchema.parse(buyer),
    answeredAt: answer?.answeredAt ?? null,
    timezone: resolveTimezone(organization.timezone, appTimezone()),
  };
}

async function answerData(
  tx: QuoteClient,
  { id, organizationId }: OpenShareLink,
  buyer: Buyer,
  input: AnswerQuoteValues,
) {
  const origin = {
    answeredAt: new Date(),
    channel: "link",
    shareLinkId: id,
  };
  if (input.answer === "rejected") {
    const { answer, comment } = input;
    return { ...origin, answer, comment };
  }
  const { answer, firstName, lastName, email, locale } = input;
  return {
    ...origin,
    answer,
    firstName,
    lastName,
    email,
    consentText: await consentText(tx, { organizationId }, { locale, buyer }),
  };
}

export async function answerThroughLink(
  link: OpenShareLink,
  input: AnswerQuoteValues,
): Promise<SavedAnswer> {
  const { organizationId } = link;
  const actor = externalActor({ organizationId });
  const isAccepted = input.answer === "accepted";
  const saved = await prisma.$transaction(async (tx) => {
    const { version, buyer, answeredAt, timezone } = await lockedVersion(
      tx,
      link,
    );
    // WHY: somebody may have closed the link while this request waited for the lock.
    if (!(await holdShareLink(tx, QUOTE_TARGET, link))) {
      throw refusal("quotes.link-closed");
    }
    // WHY: a second click or a repeated request gets the day of the first answer.
    if (answeredAt !== null && version.status === input.answer) {
      return { answeredOn: calendarDayInTimeZone(answeredAt, timezone) };
    }
    const code = answerRefusal(version, timezone);
    if (code !== null) {
      throw refusal(code);
    }
    const data = await answerData(tx, link, buyer, input);
    const transition = isAccepted ? "accept" : "reject";
    const change = await saveAnswer(tx, actor, version, transition, data);
    const payloads = answerPayloads(version, change);
    const origin = { organizationId, actorUserId: null, serviceMode: false };
    const announced = [
      await emitEvent(origin, "quotes.status-changed", payloads.statusChanged, {
        tx,
      }),
      isAccepted
        ? await emitEvent(origin, "quotes.accepted", payloads.accepted, { tx })
        : await emitEvent(origin, "quotes.rejected", payloads.rejected, { tx }),
    ];
    return {
      answeredOn: calendarDayInTimeZone(data.answeredAt, timezone),
      done: { change, announced },
    };
  });
  if (saved.done !== undefined) {
    await auditTransition(quoteWorkflow, actor, saved.done.change);
    for (const { afterCommit } of saved.done.announced) {
      await afterCommit();
    }
  }
  return { answeredOn: saved.answeredOn };
}
