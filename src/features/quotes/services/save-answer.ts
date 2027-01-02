import { applyTransition, type ExternalActor } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { AnswerKind } from "../contracts/answer.types";
import { quoteWorkflow } from "../quote-workflow";
import type { FoundVersion } from "./find-version";
import type { QuoteClient } from "./quote-client";
import { quoteScope } from "./quote-scope";
import { isAfterLastDay } from "./send-version";

export type AnsweredVersion = Pick<
  FoundVersion,
  "id" | "versionNumber" | "status" | "validUntil" | "net" | "gross"
> & { quote: Pick<FoundVersion["quote"], "id" | "number" | "currency"> };

type AnswerData = Pick<
  Prisma.QuoteAnswerUncheckedCreateInput,
  | "answer"
  | "firstName"
  | "lastName"
  | "email"
  | "consentText"
  | "comment"
  | "answeredAt"
  | "channel"
  | "shareLinkId"
  | "recordedById"
>;

type AnswerTransition =
  "accept" | "reject" | "record-acceptance" | "record-rejection";

const REFUSALS: Partial<Record<string, string>> = {
  accepted: "quotes.already-accepted",
  rejected: "quotes.already-rejected",
  superseded: "quotes.outdated",
  expired: "quotes.expired",
};

export function answerRefusal(
  { status, validUntil }: Pick<AnsweredVersion, "status" | "validUntil">,
  timezone: string,
): string | null {
  if (status !== "sent") {
    return REFUSALS[status] ?? "quotes.not-sent";
  }
  return isAfterLastDay(validUntil, timezone) ? "quotes.expired" : null;
}

export async function saveAnswer(
  tx: QuoteClient,
  actor: OrgContext | ExternalActor,
  version: AnsweredVersion,
  transition: AnswerTransition,
  data: AnswerData & { answer: AnswerKind },
): Promise<StatusTransition> {
  const { organizationId } = actor;
  const isAccepted = data.answer === "accepted";
  const change = await applyTransition(tx, quoteWorkflow, actor, {
    recordId: version.id,
    transition,
    from: "sent",
  });
  await tx.quoteAnswer.create({
    data: {
      ...data,
      organizationId,
      quoteId: version.quote.id,
      versionId: version.id,
      acceptedQuoteId: isAccepted ? version.quote.id : null,
    },
  });
  if (isAccepted) {
    await tx.quote.updateMany({
      where: {
        ...quoteScope.every("the accepted version is the current one"),
        id: version.quote.id,
        organizationId,
        archivedAt: null,
      },
      data: { currentVersionId: version.id },
    });
  }
  return change;
}

export function answerPayloads(
  { id, versionNumber, net, gross, quote }: AnsweredVersion,
  change: StatusTransition,
) {
  const { id: quoteId, number, currency } = quote;
  const facts = { quoteId, number, versionNumber };
  return {
    statusChanged: { ...change, ...facts },
    rejected: { ...facts, versionId: id },
    accepted: { ...facts, versionId: id, net, gross, currency },
  };
}
