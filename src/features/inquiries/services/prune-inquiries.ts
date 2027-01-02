import { subDays, subMonths } from "date-fns";
import { deleteStatusHistory } from "@/features/workflows/api";
import type { Prisma } from "@/generated/prisma/client";
import { errorNameOf } from "@/shared/lib/error-name";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { inquiryWorkflow } from "../inquiry-workflow";
import { readSettings } from "./settings";

const PAGE_SIZE = 100;
const SPAM_DAYS = 30;

async function outdatedWhere(
  job: OrganizationJobContext,
): Promise<Prisma.InquiryWhereInput> {
  const now = new Date();
  const { keepMonths } = await readSettings(prisma, job);
  return {
    organizationId: job.organizationId,
    OR: [
      { status: "done", statusSince: { lt: subMonths(now, keepMonths) } },
      { status: "spam", statusSince: { lt: subDays(now, SPAM_DAYS) } },
    ],
  };
}

// WHY: the next page starts after the last id, so an inquiry that failed is not read again.
async function* outdatedInquiries(
  where: Prisma.InquiryWhereInput,
): AsyncGenerator<string> {
  let after: string | undefined;
  let isLast = false;
  while (!isLast) {
    const page = await prisma.inquiry.findMany({
      where: { ...where, ...(after !== undefined && { id: { gt: after } }) },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      select: { id: true },
    });
    yield* page.map(({ id }) => id);
    after = page.at(-1)?.id;
    isLast = page.length < PAGE_SIZE;
  }
}

function deleteInquiry(
  job: OrganizationJobContext,
  where: Prisma.InquiryWhereInput,
  id: string,
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    // WHY: somebody may have opened it again since the list was read.
    const { count } = await tx.inquiry.deleteMany({ where: { ...where, id } });
    if (count > 0) {
      await deleteStatusHistory(tx, inquiryWorkflow, job, id);
    }
    return count;
  });
}

export async function pruneInquiries(
  _payload: Record<string, never>,
  job: OrganizationJobContext,
): Promise<{ deleted: number }> {
  const where = await outdatedWhere(job);
  let deleted = 0;
  let failed = 0;
  for await (const id of outdatedInquiries(where)) {
    job.signal.throwIfAborted();
    try {
      deleted += await deleteInquiry(job, where, id);
    } catch (error) {
      failed += 1;
      job.log.error("An old inquiry could not be deleted", {
        code: "INQUIRY_PRUNE_FAILED",
        organizationId: job.organizationId,
        inquiryId: id,
        err: errorNameOf(error),
      });
    }
  }
  if (failed > 0) {
    throw new JobFailure(`${failed} old inquiries were not deleted`, {
      retryable: true,
    });
  }
  return { deleted };
}
