import { applyTransition, auditTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import { errorNameOf } from "@/shared/lib/error-name";
import { emitEvent } from "@/shared/lib/events/emit-event";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, dayToDateColumn } from "@/shared/lib/timezone";
import { quoteWorkflow } from "../quote-workflow";
import { lockQuote } from "./quote-client";

const PAGE_SIZE = 100;

interface OverdueVersion {
  id: string;
  quoteId: string;
}

function overdueWhere({ organizationId, timezone }: OrganizationJobContext) {
  const today = calendarDayInTimeZone(new Date(), timezone);
  return {
    organizationId,
    status: "sent",
    validUntil: { lt: dayToDateColumn(today) },
  };
}

// WHY: the next page starts after the last id, so a version that failed is not read again.
async function* overdueVersions(
  job: OrganizationJobContext,
): AsyncGenerator<OverdueVersion> {
  let after: string | undefined;
  let isLast = false;
  while (!isLast) {
    const page = await prisma.quoteVersion.findMany({
      where: {
        ...overdueWhere(job),
        ...(after !== undefined && { id: { gt: after } }),
      },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      select: { id: true, quoteId: true },
    });
    yield* page;
    after = page.at(-1)?.id;
    isLast = page.length < PAGE_SIZE;
  }
}

async function expireVersion(
  job: OrganizationJobContext,
  { id, quoteId }: OverdueVersion,
): Promise<StatusTransition | null> {
  const done = await prisma.$transaction(async (tx) => {
    await lockQuote(tx, job, quoteId);
    // WHY: the customer may have answered, or a newer version gone out, before this lock.
    const version = await tx.quoteVersion.findFirst({
      where: { ...overdueWhere(job), id },
      select: { versionNumber: true, quoteNumber: true },
    });
    if (version === null) {
      return null;
    }
    const change = await applyTransition(tx, quoteWorkflow, job, {
      recordId: id,
      transition: "expire",
      from: "sent",
    });
    const { versionNumber, quoteNumber: number } = version;
    const facts = { quoteId, number, versionNumber };
    const announced = [
      await emitEvent(
        job,
        "quotes.status-changed",
        { ...change, ...facts },
        { tx },
      ),
      await emitEvent(
        job,
        "quotes.expired",
        { ...facts, versionId: id },
        { tx },
      ),
    ];
    return { change, announced };
  });
  if (done === null) {
    return null;
  }
  await auditTransition(quoteWorkflow, job, done.change);
  for (const { afterCommit } of done.announced) {
    await afterCommit();
  }
  return done.change;
}

export async function expireVersions(
  _payload: Record<string, never>,
  ctx: OrganizationJobContext,
): Promise<{ expired: number }> {
  // WHY: the day decides, not the person who started the job by hand.
  const job = { ...ctx, actorUserId: null, serviceMode: false };
  let expired = 0;
  let failed = 0;
  for await (const version of overdueVersions(job)) {
    job.signal.throwIfAborted();
    try {
      expired += (await expireVersion(job, version)) === null ? 0 : 1;
    } catch (error) {
      failed += 1;
      job.log.error("A quote could not expire", {
        code: "QUOTE_EXPIRE_FAILED",
        organizationId: job.organizationId,
        versionId: version.id,
        err: errorNameOf(error),
      });
    }
  }
  if (failed > 0) {
    throw new JobFailure(`${failed} versions of quotes did not expire`, {
      retryable: true,
    });
  }
  return { expired };
}
