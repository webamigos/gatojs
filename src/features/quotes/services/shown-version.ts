import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { QuoteContext } from "./quote-client";
import { quoteScope } from "./quote-scope";

const NO_SUCH_NUMBER = 0;

export async function shownVersionId(
  context: QuoteContext,
  quoteId: string,
  versionNumber: number | undefined,
): Promise<string | null> {
  if (!isId(quoteId)) {
    return null;
  }
  const { organizationId } = context;
  const quote = await prisma.quote.findFirst({
    where: quoteScope.where(context, {
      id: quoteId,
      organizationId,
      archivedAt: anyArchiveState,
    }),
    select: {
      currentVersionId: true,
      versions: {
        where: {
          organizationId,
          versionNumber: versionNumber ?? NO_SUCH_NUMBER,
        },
        select: { id: true },
      },
    },
  });
  if (!quote) {
    return null;
  }
  return versionNumber === undefined
    ? quote.currentVersionId
    : (quote.versions.at(0)?.id ?? null);
}
